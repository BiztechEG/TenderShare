import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Bot, type BotConfig, type Context, GrammyError, HttpError, InlineKeyboard, InputFile } from 'grammy';
import type { Message } from 'grammy/types';
import type { Db } from '../db/database.ts';
import type { Logger } from '../logger.ts';
import { PLATFORM_NAMES, targetName } from '../platforms.ts';
import { adminActions, type IdeaActions } from '../posts/actions.ts';
import { localTime, type Post, PostRefused, type Posts, SELF_APPROVED, type Target, type Who } from '../posts/posts.ts';

export interface ApprovalBotOptions {
  /** The bot's token from BotFather; a secret, never logged */
  token: string;
  /** The admin's chats; the bot answers no other (APR-02) */
  chatIds: readonly string[];
  db: Db;
  posts: Posts;
  actions?: IdeaActions | undefined;
  log: Logger;
  /** grammY's own settings; the tests give the bot's details and a fetch that answers for Telegram */
  config?: BotConfig<Context> | undefined;
  /** The clock of the kept alerts (APR-11); the tests give their own */
  now?: (() => Date) | undefined;
  /**
   * APPROVAL=off (APR-15, ADR-082): the program approves by itself what it can, run before each offer. The posts it
   * approved are offered with reject and swap only, and one it held says why it waits for the admin.
   */
  selfApprove?: (() => void) | undefined;
}

export type ApprovalBot = ReturnType<typeof createApprovalBot>;

/** A press on a button the approval itself does not know (ENG-02's reply buttons), in an admin chat */
export interface Press {
  data: string;
  chat: string;
  /** The pressed message */
  messageId: number | undefined;
  who: Who;
  /** Answers the press; the text is shown to the presser (cut to Telegram's limit) */
  answer(text?: string): Promise<void>;
}

/** An admin's text that replies to one of the bot's messages (ENG-02: the reply to publish) */
export interface AdminText {
  chat: string;
  text: string;
  /** The bot's message it replies to */
  repliedTo: number;
  who: Who;
  /** Answers in that chat, under the admin's message */
  reply(text: string): Promise<void>;
}

/** Telegram's limits: a message's text, and the text shown when a button is pressed */
const TEXT_LIMIT = 4096;
const ANSWER_LIMIT = 200;
const CUT = '\n… (الباقي على البورد)';
/** A button: the action, the post and the revision it was sent for (overview §2) */
const BUTTON = /^(approve|ask-reject|reject|back|swap):(\d+):(\d+)$/;
const START_AGAIN_MS = 5 * 60_000;
/** A presser's name is their own text: kept to this many characters (APR-14) */
const NAME_LIMIT = 64;
const UNEXPECTED = 'حصل خطأ مش متوقع والبوست متغيّرش. التفاصيل في اللوج.';
/** An alert sent this long after it happened says it is late (APR-11) */
const LATE_AFTER_MS = 60_000;
/** Alerts kept longer than this go together in one summary message (APR-11) */
const SUMMARY_AFTER_MS = 24 * 60 * 60_000;
const SUMMARY_CUT = '\n… (الباقي في اللوج)';
/** A network failure before any connection to Telegram was made: the message surely did not reach it (ADR-070) */
const NOT_CONNECTED = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'ENETDOWN']);

/** True for a network failure before any connection to Telegram was made: what was sent surely did not reach it */
export function telegramNotConnected(err: unknown): boolean {
  return err instanceof HttpError && NOT_CONNECTED.has(String((err.error as { code?: unknown } | null)?.code));
}

interface AlertRow {
  id: number;
  text: string;
  happened_at: string;
}

interface MessageRow {
  id: number;
  post_id: number;
  revision: number;
  chat_id: string;
  message_id: number;
  self_approved: number;
}

/** A target the program approved by itself and has not sent yet (APR-15): the admin may still reject it */
const selfApproved = (t: Target) => t.state === 'approved' && t.approvedBy === SELF_APPROVED;
/** True when the post waits for the admin's approval; false when the program approved it by itself (APR-15) */
const waitsForAdmin = (post: Post) => post.targets.some((t) => t.state === 'prepared');
/** A post the admin is offered: one waiting for approval (APR-02), or one approved by the program itself (APR-15) */
const offered = (post: Post) => post.targets.some((t) => t.state === 'prepared' || selfApproved(t));

/**
 * The Telegram approval bot (APR-02): sends each post waiting for approval to the admin's chats, once per revision,
 * with approve, reject and swap buttons for that revision; a press goes through the same posts component as the
 * board. When a post changes or has nothing waiting any more, the buttons of its older messages are taken off. It
 * also carries the program's alerts.
 */
/** Who pressed a button (APR-14): their Telegram name and @username at the press, and the chat it came from */
export function whoOf(ctx: Pick<Context, 'from' | 'chat'>): Who {
  const cut = (text: string | undefined) => {
    const clean = (text ?? '').replace(/\s+/g, ' ').trim();
    return clean === '' ? null : [...clean].slice(0, NAME_LIMIT).join('');
  };
  return {
    chat: String(ctx.chat?.id ?? ctx.from?.id ?? ''),
    name: cut([ctx.from?.first_name, ctx.from?.last_name].filter(Boolean).join(' ')),
    username: cut(ctx.from?.username),
  };
}

export function createApprovalBot(options: ApprovalBotOptions) {
  const { token, db, posts, actions = {}, log, config, now = () => new Date(), selfApprove } = options;
  const chats = new Set(options.chatIds);
  const bot = new Bot(token, config);
  // grammY keeps the token out of its error messages; this is a second guard for anything else that is logged.
  const problem = (err: unknown) => (err instanceof Error ? err.message : String(err)).split(token).join('<token>');

  const describe = (post: Post) => (actions.describe ? actions.describe(post) : `${post.kind} · ${post.items.map((i) => `${i.kind} ${i.id}`).join('، ')}`);
  const data = (action: string, post: Post) => `${action}:${post.id}:${post.revision}`;
  // A post the program approved by itself has no approve button: only its rejection or swap is left (APR-15).
  const buttons = (post: Post) => {
    const keyboard = waitsForAdmin(post) ? new InlineKeyboard().text('موافقة ✅', data('approve', post)) : new InlineKeyboard();
    keyboard.text('رفض', data('ask-reject', post));
    return actions.swap ? keyboard.text('بدّل بغيره', data('swap', post)) : keyboard;
  };
  const confirmReject = (post: Post) => new InlineKeyboard().text('أيوه، ارفضه', data('reject', post)).text('رجوع', data('back', post));

  /**
   * The post as the admin approves it: what it is, each waiting platform's time and its story's (EXT-01), and its
   * captions. One the program approved by itself says so; one it held says why (APR-15).
   */
  function postText(post: Post, imageMissing: boolean): string {
    const asking = waitsForAdmin(post);
    const waiting = post.targets.filter((t) => (asking ? t.state === 'prepared' : selfApproved(t)));
    const head = [`بوست ${post.id} · نسخة ${post.revision}: ${asking ? 'مستني موافقتك' : 'اتوافق عليه لوحده، وهيتنشر في ميعاده لو مارفضتوش'}`];
    const held = asking && selfApprove ? posts.heldReason(post) : null;
    if (held) head.push(`ماتوافقش عليه لوحده: ${held}`);
    head.push(describe(post));
    for (const t of waiting) head.push(`${targetName(t)}: ${t.at.replace('T', ' ')}`);
    if (post.endsAt) head.push(`آخره ${post.endsAt.replace('T', ' ')}`);
    if (imageMissing) head.push('(صورة البوست مش موجودة على الجهاز: بص عليه في البورد)');
    // Platforms with the same caption are shown once; a story has none.
    const captions = new Map<string, string[]>();
    for (const t of waiting.filter((w) => w.format === 'feed')) {
      const caption = post.captions[t.platform] ?? '';
      captions.set(caption, [...(captions.get(caption) ?? []), PLATFORM_NAMES[t.platform]]);
    }
    const text = [head.join('\n'), ...[...captions].map(([caption, names]) => `— ${names.join('، ')} —\n${caption}`)].join('\n\n');
    return text.length > TEXT_LIMIT ? text.slice(0, TEXT_LIMIT - CUT.length) + CUT : text;
  }

  // A send that Telegram refuses (a chat that never started the bot, a blocked bot) is logged once, not every minute.
  const failing = new Map<string, string>();
  const report = (key: string, text: string) => {
    if (failing.get(key) === text) return;
    failing.set(key, text);
    log.error(text);
  };

  /** The image read now, so a file that cannot be read costs only its own photo, never the other posts (RV19-04) */
  const imageOf = (post: Post): Buffer | null => {
    // A post made with no image (the digest, PUB-01) is a text message.
    if (!post.image) return null;
    try {
      return readFileSync(post.image);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') report(`image ${post.image}`, `Telegram: the image of post ${post.id} could not be read; sent without it: ${problem(err)}`);
      return null;
    }
  };
  // A photo already sent for a revision is not sent again when only its message failed (RV19-03).
  const photosSent = new Set<string>();

  async function send(post: Post, chat: string): Promise<void> {
    const key = `${post.id}:${post.revision}:${chat}`;
    const image = imageOf(post);
    if (image && !photosSent.has(key)) {
      await bot.api.sendPhoto(chat, new InputFile(image, path.basename(post.image)), { caption: `بوست ${post.id} · نسخة ${post.revision}` });
      photosSent.add(key);
    }
    const message = await bot.api.sendMessage(chat, postText(post, image === null && post.image !== ''), { reply_markup: buttons(post) });
    // One row per revision and chat: a message sent again the other way (APR-15) takes the place of the closed one.
    db.prepare(
      `INSERT INTO bot_messages (post_id, revision, chat_id, message_id, sent_at, self_approved) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (post_id, revision, chat_id) DO UPDATE SET message_id = excluded.message_id, sent_at = excluded.sent_at, self_approved = excluded.self_approved, closed_at = NULL`,
    ).run(
      post.id,
      post.revision,
      chat,
      message.message_id,
      new Date().toISOString(),
      waitsForAdmin(post) ? 0 : 1,
    );
    photosSent.delete(key);
  }

  /** Takes a message's buttons off; false when Telegram may try again later (too many requests, its own error) */
  async function takeButtonsOff(chat: string, messageId: number): Promise<boolean> {
    try {
      await bot.api.editMessageReplyMarkup(chat, messageId, { reply_markup: new InlineKeyboard() });
      return true;
    } catch (err) {
      if (!(err instanceof GrammyError)) throw err;
      // 400 and 403: the message is gone, has no buttons already, or the chat blocked the bot; nothing left to take off (RV19-02).
      if (err.error_code === 400 || err.error_code === 403) return true;
      report(`close ${chat}:${messageId}`, `Telegram: the buttons of message ${messageId} in chat ${chat} could not be taken off; trying again in a minute: ${problem(err)}`);
      return false;
    }
  }

  /**
   * Takes the buttons off messages whose post changed or has nothing waiting, then sends what has not been sent. With
   * APPROVAL=off the program first approves what it can (APR-15); a message sent before that, or before the approval
   * was taken back, is replaced, so its buttons always match the post.
   */
  async function sync(): Promise<void> {
    if (selfApprove) {
      try {
        selfApprove();
        failing.delete('self-approve');
      } catch (err) {
        report('self-approve', `The posts could not be approved by the program itself; trying again in a minute: ${problem(err)}`);
      }
    }
    try {
      const open = db.prepare('SELECT id, post_id, revision, chat_id, message_id, self_approved FROM bot_messages WHERE closed_at IS NULL ORDER BY id').all() as MessageRow[];
      for (const row of open) {
        const post = posts.get(row.post_id);
        if (post && post.revision === row.revision && offered(post) && row.self_approved === (waitsForAdmin(post) ? 0 : 1)) continue;
        if (await takeButtonsOff(row.chat_id, row.message_id)) close.run(new Date().toISOString(), row.id);
      }
      // A message the other way whose buttons are still on waits for them to come off before its replacement is sent.
      const sent = db.prepare('SELECT 1 FROM bot_messages WHERE post_id = ? AND revision = ? AND chat_id = ? AND (self_approved = ? OR closed_at IS NULL)');
      for (const post of posts.list().filter(offered)) {
        for (const chat of chats) {
          if (sent.get(post.id, post.revision, chat, waitsForAdmin(post) ? 0 : 1)) continue;
          try {
            await send(post, chat);
            failing.delete(chat);
          } catch (err) {
            if (!(err instanceof GrammyError)) throw err;
            report(chat, `Telegram: post ${post.id} could not be sent to chat ${chat}: ${problem(err)}`);
          }
        }
      }
      failing.delete('network');
    } catch (err) {
      report('network', `Telegram: the posts waiting for approval could not be sent; trying again in a minute: ${problem(err)}`);
    }
  }

  const close = db.prepare('UPDATE bot_messages SET closed_at = ? WHERE id = ?');
  const openMessage = db.prepare('SELECT 1 FROM bot_messages WHERE post_id = ? AND revision = ? AND chat_id = ? AND message_id = ? AND closed_at IS NULL');

  // One sync at a time: the minute job and a press never send the same post twice. A press that changes a message's
  // buttons waits its turn too, so it never gives back buttons a sync has just taken off (RV19-05). None after the stop.
  let syncing: Promise<void> = Promise.resolve();
  let closed = false;
  const queue = (work: () => Promise<void>): Promise<void> => (closed ? syncing : (syncing = syncing.then(work)));
  const offer = (): Promise<void> => queue(sync);

  // A group's messages go to the comments first (ENG-01): the channel's discussion group holds the comments on its posts.
  let groupMessages: ((message: Message) => boolean) | null = null;
  // The other buttons go to the comments' replies (ENG-02) and the published posts' messages (APR-15), the admin's
  // replies to the bot's messages to the comments' replies; each says true when it knew what it got.
  const presses: ((press: Press) => Promise<boolean>)[] = [];
  let adminTexts: ((text: AdminText) => Promise<boolean>) | null = null;

  // Only the admin's chats are answered; another chat's ID is logged so it can be added to the settings (APR-02).
  bot.use(async (ctx, next) => {
    const chat = ctx.chat?.id;
    let comments = false;
    if (groupMessages && ctx.message && (ctx.chat?.type === 'group' || ctx.chat?.type === 'supergroup')) {
      try {
        comments = groupMessages(ctx.message);
      } catch (err) {
        comments = true;
        log.error(`Telegram: a message in group ${chat} could not be read as a comment: ${problem(err)}`);
      }
    }
    if (chat !== undefined && chats.has(String(chat))) return next();
    // The discussion group's other messages are no update for the bot: left out quietly.
    if (comments) return;
    log.warn(`Telegram: ignored an update from chat ${chat ?? 'unknown'}, not in TELEGRAM_CHAT_IDS`);
  });

  bot.command('start', async (ctx) => {
    await ctx.reply('أهلًا. هبعتلك هنا كل بوست مستني موافقة بزراير الموافقة والرفض والتبديل، وتنبيهات البرنامج.');
  });

  bot.on('callback_query:data', async (ctx) => {
    const match = BUTTON.exec(ctx.callbackQuery.data);
    if (!match) {
      const press: Press = {
        data: ctx.callbackQuery.data,
        chat: String(ctx.chat?.id),
        messageId: ctx.callbackQuery.message?.message_id,
        who: whoOf(ctx),
        answer: async (text) => void (await ctx.answerCallbackQuery(text === undefined ? undefined : { text: text.slice(0, ANSWER_LIMIT) })),
      };
      for (const take of presses) if (await take(press)) return;
      return void (await ctx.answerCallbackQuery());
    }
    const [, action, idText, revisionText] = match as unknown as [string, string, string, string];
    const id = Number(idText);
    const revision = Number(revisionText);

    if (action === 'ask-reject' || action === 'back') {
      const chat = String(ctx.chat?.id);
      const messageId = ctx.callbackQuery.message?.message_id;
      await queue(async () => {
        const post = posts.get(id);
        if (!post || post.revision !== revision) return void (await ctx.answerCallbackQuery({ text: `البوست ${id} اتغيّر: بص على آخر رسالة ليه` }));
        // A message whose buttons were taken off (its post approved meanwhile, say) never gets them back.
        if (messageId === undefined || !openMessage.get(id, revision, chat, messageId) || !offered(post)) {
          await ctx.answerCallbackQuery({ text: `البوست ${id} مبقاش مستني موافقتك` });
          if (messageId !== undefined) await takeButtonsOff(chat, messageId);
          return;
        }
        await ctx.answerCallbackQuery();
        await ctx.editMessageReplyMarkup({ reply_markup: action === 'back' ? buttons(post) : confirmReject(post) });
      });
      return;
    }

    let text: string;
    try {
      const admin = adminActions(posts, actions, 'bot', whoOf(ctx));
      text = action === 'approve' ? admin.approve(id, revision) : action === 'reject' ? admin.reject(id, revision) : await admin.swap(id, revision);
    } catch (err) {
      if (err instanceof PostRefused) {
        text = err.message;
      } else {
        log.error(`Telegram action ${action} on post ${id} failed: ${problem(err)}`);
        text = UNEXPECTED;
      }
    }
    await ctx.answerCallbackQuery({ text: text.slice(0, ANSWER_LIMIT) });
    await ctx.reply(text);
    await offer();
  });

  // An admin's text replying to one of the bot's messages: the text to publish as a reply to a comment (ENG-02).
  bot.on('message:text', async (ctx) => {
    const repliedTo = ctx.message.reply_to_message;
    if (!adminTexts || !repliedTo || repliedTo.from?.id !== ctx.me.id) return;
    await adminTexts({
      chat: String(ctx.chat.id),
      text: ctx.message.text,
      repliedTo: repliedTo.message_id,
      who: whoOf(ctx),
      reply: async (text) => void (await ctx.reply(text.slice(0, TEXT_LIMIT), { reply_parameters: { message_id: ctx.message.message_id } })),
    });
  });

  bot.catch((err) => log.error(`Telegram: ${problem(err.error)}`));

  let stopped = false;
  let again: NodeJS.Timeout | undefined;
  // Ends once polling has stopped and the presses it took have been handled: grammY's stop does not wait for them (RV19-01).
  let polling: Promise<void> = Promise.resolve();
  /** Starts taking presses; a start that fails (no network for long, a wrong token) is logged and tried again later */
  function start(): void {
    polling = bot
      .start({ allowed_updates: ['message', 'callback_query'], onStart: (me) => log.info(`Telegram bot @${me.username} started`) })
      .catch((err: unknown) => {
        if (stopped) return;
        log.error(`Telegram bot could not take presses; trying again in 5 minutes: ${problem(err)}`);
        again = setTimeout(start, START_AGAIN_MS);
        again.unref();
      });
  }

  /** Sends a text to every admin chat, cut to Telegram's limit; how many chats got it */
  async function sendText(message: string, what: string): Promise<number> {
    let reached = 0;
    for (const chat of chats) {
      try {
        await bot.api.sendMessage(chat, message.length > TEXT_LIMIT ? message.slice(0, TEXT_LIMIT) : message);
        reached++;
      } catch (err) {
        log.error(`Telegram: ${what} could not be sent to chat ${chat}: ${problem(err)}`);
      }
    }
    return reached;
  }

  // Every alert is kept per chat before it is sent, so a network down or a restart loses none (APR-11, ADR-070).
  const keep = db.prepare("INSERT INTO alerts (chat_id, text, happened_at, state) VALUES (?, ?, ?, 'waiting')");
  const waitingFor = db.prepare("SELECT id, text, happened_at FROM alerts WHERE chat_id = ? AND state = 'waiting' ORDER BY id");
  // Taken only while still `waiting`: a row another round or program took is never sent twice (RV81-02).
  const sending = db.prepare("UPDATE alerts SET state = 'sending', tries = tries + 1 WHERE id = ? AND state = 'waiting'");
  const sentAt = db.prepare("UPDATE alerts SET state = 'sent', sent_at = ? WHERE id = ?");
  const failed = db.prepare('UPDATE alerts SET state = ?, last_error = ? WHERE id = ?');
  const each = db.transaction((rows: AlertRow[], mark: (id: number) => void) => {
    for (const row of rows) mark(row.id);
  });
  const shown = (iso: string) => localTime(new Date(iso)).replace('T', ' ');
  const waited = (row: AlertRow, at: Date) => at.getTime() - Date.parse(row.happened_at) >= LATE_AFTER_MS;
  const TAKEN = new Error('taken by another round');
  const claim = db.transaction((rows: AlertRow[]) => {
    if (rows.some((row) => sending.run(row.id).changes !== 1)) throw TAKEN;
  });
  // Rows Telegram surely did not take whose `waiting` could not be written, with their chat: written before that chat's
  // next round reads, and at the stop, so they are neither skipped nor turned `unknown` by a restart (RV81-01, RV82-01).
  const unmarked = new Map<number, string>();
  /** Writes `waiting` on a chat's unmarked rows; false while it still cannot, so that chat waits and the others go on */
  function markUnmarked(chat: string): boolean {
    for (const [id, of] of unmarked) {
      if (of !== chat) continue;
      try {
        failed.run('waiting', 'its state could not be written after Telegram refused it', id);
        unmarked.delete(id);
      } catch (err) {
        log.error(`Telegram: an alert Telegram did not take could not be marked to try again in chat ${chat}; trying in a minute: ${problem(err)}`);
        return false;
      }
    }
    return true;
  }
  // Alerts that could not be kept before sending was opened: sent once it opens, never by a program that stops at its
  // port first (RV82-02).
  const early: string[] = [];

  /** An alert left `sending` by a stop may have reached Telegram: never sent again by itself */
  function settleCutOff(): void {
    try {
      for (const row of db.prepare("SELECT id, chat_id, text FROM alerts WHERE state = 'sending' ORDER BY id").all() as (AlertRow & { chat_id: string })[]) {
        failed.run('unknown', 'the program stopped while it was sent', row.id);
        log.warn(`Telegram: an alert to chat ${row.chat_id} was being sent when the program stopped, and may have reached it or not; not sent again by itself: ${row.text}`);
      }
    } catch (err) {
      log.error(`Telegram: the alerts left sending at the last stop could not be settled; they stay unsent: ${problem(err)}`);
    }
  }

  /** One message: an alert as it is, or saying when it happened when it waited; several kept past a day in one summary */
  function alertMessage(rows: AlertRow[], at: Date): string {
    const [first] = rows as [AlertRow];
    if (rows.length === 1) {
      const text = waited(first, at) ? `⚠️ تنبيه متأخر، حصل ${shown(first.happened_at)}:\n${first.text}` : `⚠️ ${first.text}`;
      return text.length > TEXT_LIMIT ? text.slice(0, TEXT_LIMIT) : text;
    }
    const text = [`⚠️ تنبيهات اتأخرت أكتر من يوم (${rows.length}):`, ...rows.map((row) => `${shown(row.happened_at)}: ${row.text}`)].join('\n\n');
    return text.length > TEXT_LIMIT ? text.slice(0, TEXT_LIMIT - SUMMARY_CUT.length) + SUMMARY_CUT : text;
  }

  /** True when Telegram surely did not take a send: it answered with an error, or no connection was made (ADR-070) */
  const notTaken = (err: unknown) => err instanceof GrammyError || telegramNotConnected(err);

  /** Sends each chat's kept alerts in the order they happened; a chat stops at its first failure, to keep that order */
  async function sendKept(): Promise<void> {
    for (const chat of chats) {
      try {
        if (!markUnmarked(chat)) continue;
        const rows = waitingFor.all(chat) as AlertRow[];
        if (rows.length === 0) continue;
        const at = now();
        const old = rows.filter((row) => at.getTime() - Date.parse(row.happened_at) > SUMMARY_AFTER_MS);
        const recent = rows.filter((row) => !old.includes(row));
        const messages = old.length > 1 ? [old, ...recent.map((row) => [row])] : rows.map((row) => [row]);
        const late: AlertRow[] = [];
        for (const message of messages) {
          const text = alertMessage(message, at);
          try {
            claim(message);
          } catch (err) {
            if (err === TAKEN) break;
            throw err;
          }
          try {
            await bot.api.sendMessage(chat, text);
          } catch (err) {
            if (notTaken(err)) {
              try {
                each(message, (id) => failed.run('waiting', problem(err), id));
              } catch (markErr) {
                for (const row of message) unmarked.set(row.id, chat);
                throw markErr;
              }
              // Once until a send works, even when Telegram's words change between tries, such as "retry after N" (RV81-04).
              if (!failing.has(`alert ${chat}`)) report(`alert ${chat}`, `Telegram: an alert could not be sent to chat ${chat}; kept and tried again every minute: ${problem(err)}`);
            } else {
              each(message, (id) => failed.run('unknown', problem(err), id));
              log.error(`Telegram: an alert to chat ${chat} may have reached it or not (${problem(err)}); not sent again by itself: ${text}`);
            }
            break;
          }
          each(message, (id) => sentAt.run(new Date().toISOString(), id));
          failing.delete(`alert ${chat}`);
          late.push(...message.filter((row) => waited(row, at)));
        }
        if (late.length > 0) log.info(`Telegram: ${late.length} alert(s) kept since ${shown(late[0]!.happened_at)} went to chat ${chat} at ${shown(at.toISOString())}`);
      } catch (err) {
        log.error(`Telegram: the kept alerts of chat ${chat} could not be sent; trying again in a minute: ${problem(err)}`);
      }
    }
  }
  // One round at a time, in the order asked; none after the stop. Nothing is sent before `openAlerts`, once the board
  // holds its port: a second program started on the same database only keeps (RV81-02).
  let alerting: Promise<void> = Promise.resolve();
  let sendingOpen = false;
  const inTurn = (work: () => Promise<unknown>): Promise<void> => (alerting = alerting.then(work).then(() => undefined));
  const sendKeptInTurn = (): Promise<void> => (closed || !sendingOpen ? alerting : inTurn(sendKept));

  return {
    bot,
    start,
    offer,
    /**
     * Hands each message from a group to `take` before the admin's chats are checked (ENG-01); `take` says true for a
     * group it reads, so its messages are not logged as ignored
     */
    takeGroupMessages(take: (message: Message) => boolean): void {
      groupMessages = take;
    },
    /**
     * Hands the presses on buttons the approval does not know, and the admin's texts replying to the bot's messages,
     * to the comments' replies (ENG-02); each says true when it knew what it got
     */
    takeReplies(press: (press: Press) => Promise<boolean>, text: (text: AdminText) => Promise<boolean>): void {
      presses.push(press);
      adminTexts = text;
    },
    /** Hands the presses on buttons the approval does not know to `take` too (APR-15); it says true when they are its own */
    takePresses(take: (press: Press) => Promise<boolean>): void {
      presses.push(take);
    },
    /**
     * Sends the admin an alert in every chat (overview §1). It is kept first, so one Telegram does not take now goes
     * with the next round, in its order and saying when it happened (APR-11)
     */
    async alert(text: string): Promise<void> {
      if (closed) return void log.warn(`Telegram: an alert came after the bot stopped and was not sent: ${text}`);
      const at = now().toISOString();
      try {
        db.transaction(() => {
          for (const chat of chats) keep.run(chat, text, at);
        })();
      } catch (err) {
        log.error(`Telegram: an alert could not be kept, so it is sent once only: ${problem(err)}`);
        // In turn, so the stop waits for it (RV81-03); held until sending is opened (RV82-02).
        if (!sendingOpen) return void early.push(text);
        await inTurn(() => sendText(`⚠️ ${text}`, 'an alert'));
        return;
      }
      await sendKeptInTurn();
    },
    /**
     * Opens sending alerts, once the board holds its port: settles the alerts a stop cut off. Alerts made before it are
     * only kept, so a second program started on the same database sends none (RV81-02)
     */
    openAlerts(): void {
      if (sendingOpen || closed) return;
      sendingOpen = true;
      settleCutOff();
      for (const text of early.splice(0)) void inTurn(() => sendText(`⚠️ ${text}`, 'an alert'));
    },
    /** Sends the alerts kept for Telegram, every minute and at start (APR-11) */
    sendKept: sendKeptInTurn,
    /**
     * Sends the admin a plain message in every chat, such as the weekly report (EXT-02); a chat it cannot reach is
     * logged. True when a chat got it or there is none to send to, false when every chat failed.
     */
    async tell(text: string): Promise<boolean> {
      return chats.size === 0 || (await sendText(text, 'a message')) > 0;
    },
    /**
     * Stops taking presses and waits for the presses being handled and a sync still going; after it nothing more is
     * sent, so the database can be closed. Telegram not answering the stop never keeps the rest from closing (RV19-06).
     */
    async stop(): Promise<void> {
      stopped = true;
      clearTimeout(again);
      try {
        if (bot.isRunning()) await bot.stop();
      } catch (err) {
        log.warn(`Telegram: stopping could not tell Telegram which updates were taken; they may come again at the next start: ${problem(err)}`);
      }
      await polling;
      closed = true;
      await syncing;
      await alerting;
      for (const chat of new Set(unmarked.values())) markUnmarked(chat);
      for (const text of early.splice(0)) log.warn(`Telegram: an alert that could not be kept came before sending was opened, and was not sent: ${text}`);
    },
  };
}
