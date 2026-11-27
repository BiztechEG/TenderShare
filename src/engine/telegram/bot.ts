import { existsSync } from 'node:fs';
import { Bot, type BotConfig, type Context, GrammyError, InlineKeyboard, InputFile } from 'grammy';
import type { Db } from '../db/database.ts';
import type { Logger } from '../logger.ts';
import { PLATFORM_NAMES } from '../platforms.ts';
import { adminActions, type IdeaActions } from '../posts/actions.ts';
import { type Post, PostRefused, type Posts } from '../posts/posts.ts';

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
}

export type ApprovalBot = ReturnType<typeof createApprovalBot>;

/** Telegram's limits: a message's text, and the text shown when a button is pressed */
const TEXT_LIMIT = 4096;
const ANSWER_LIMIT = 200;
const CUT = '\n… (الباقي على البورد)';
/** A button: the action, the post and the revision it was sent for (overview §2) */
const BUTTON = /^(approve|ask-reject|reject|back|swap):(\d+):(\d+)$/;
const START_AGAIN_MS = 5 * 60_000;
const UNEXPECTED = 'حصل خطأ مش متوقع والبوست متغيّرش. التفاصيل في اللوج.';

interface MessageRow {
  id: number;
  post_id: number;
  revision: number;
  chat_id: string;
  message_id: number;
}

/**
 * The Telegram approval bot (APR-02): sends each post waiting for approval to the admin's chats, once per revision,
 * with approve, reject and swap buttons for that revision; a press goes through the same posts component as the
 * board. When a post changes or has nothing waiting any more, the buttons of its older messages are taken off. It
 * also carries the program's alerts.
 */
export function createApprovalBot(options: ApprovalBotOptions) {
  const { token, db, posts, actions = {}, log, config } = options;
  const chats = new Set(options.chatIds);
  const bot = new Bot(token, config);
  const admin = adminActions(posts, actions, 'bot');
  // grammY keeps the token out of its error messages; this is a second guard for anything else that is logged.
  const problem = (err: unknown) => (err instanceof Error ? err.message : String(err)).split(token).join('<token>');

  const describe = (post: Post) => (actions.describe ? actions.describe(post) : `${post.kind} · ${post.items.map((i) => `${i.kind} ${i.id}`).join('، ')}`);
  const data = (action: string, post: Post) => `${action}:${post.id}:${post.revision}`;
  const buttons = (post: Post) => {
    const keyboard = new InlineKeyboard().text('موافقة ✅', data('approve', post)).text('رفض', data('ask-reject', post));
    return actions.swap ? keyboard.text('بدّل بغيره', data('swap', post)) : keyboard;
  };
  const confirmReject = (post: Post) => new InlineKeyboard().text('أيوه، ارفضه', data('reject', post)).text('رجوع', data('back', post));

  /** The post as the admin approves it: what it is, each waiting platform's time, and its captions */
  function postText(post: Post, imageMissing: boolean): string {
    const waiting = post.targets.filter((t) => t.state === 'prepared');
    const head = [`بوست ${post.id} · نسخة ${post.revision}: مستني موافقتك`, describe(post)];
    for (const t of waiting) head.push(`${PLATFORM_NAMES[t.platform]}: ${t.at.replace('T', ' ')}`);
    if (post.endsAt) head.push(`آخره ${post.endsAt.replace('T', ' ')}`);
    if (imageMissing) head.push('(صورة البوست مش موجودة على الجهاز: بص عليه في البورد)');
    // Platforms with the same caption are shown once.
    const captions = new Map<string, string[]>();
    for (const t of waiting) {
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

  async function send(post: Post, chat: string): Promise<void> {
    const hasImage = existsSync(post.image);
    if (hasImage) await bot.api.sendPhoto(chat, new InputFile(post.image), { caption: `بوست ${post.id} · نسخة ${post.revision}` });
    const message = await bot.api.sendMessage(chat, postText(post, !hasImage), { reply_markup: buttons(post) });
    db.prepare('INSERT INTO bot_messages (post_id, revision, chat_id, message_id, sent_at) VALUES (?, ?, ?, ?, ?)').run(post.id, post.revision, chat, message.message_id, new Date().toISOString());
  }

  /** Takes the buttons off messages whose post changed or has nothing waiting, then sends what has not been sent */
  async function sync(): Promise<void> {
    try {
      const open = db.prepare('SELECT id, post_id, revision, chat_id, message_id FROM bot_messages WHERE closed_at IS NULL ORDER BY id').all() as MessageRow[];
      for (const row of open) {
        const post = posts.get(row.post_id);
        if (post && post.revision === row.revision && post.targets.some((t) => t.state === 'prepared')) continue;
        try {
          await bot.api.editMessageReplyMarkup(row.chat_id, row.message_id, { reply_markup: new InlineKeyboard() });
        } catch (err) {
          // Telegram answered (the message is gone, or has no buttons already): there is nothing left to take off.
          if (!(err instanceof GrammyError)) throw err;
        }
        db.prepare('UPDATE bot_messages SET closed_at = ? WHERE id = ?').run(new Date().toISOString(), row.id);
      }
      const sent = db.prepare('SELECT 1 FROM bot_messages WHERE post_id = ? AND revision = ? AND chat_id = ?');
      for (const post of posts.list().filter((p) => p.targets.some((t) => t.state === 'prepared'))) {
        for (const chat of chats) {
          if (sent.get(post.id, post.revision, chat)) continue;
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

  // One sync at a time: the minute job and a press never send the same post twice.
  let syncing: Promise<void> = Promise.resolve();
  const offer = (): Promise<void> => (syncing = syncing.then(sync));

  // Only the admin's chats are answered; another chat's ID is logged so it can be added to the settings (APR-02).
  bot.use(async (ctx, next) => {
    const chat = ctx.chat?.id;
    if (chat !== undefined && chats.has(String(chat))) return next();
    log.warn(`Telegram: ignored an update from chat ${chat ?? 'unknown'}, not in TELEGRAM_CHAT_IDS`);
  });

  bot.command('start', async (ctx) => {
    await ctx.reply('أهلًا. هبعتلك هنا كل بوست مستني موافقة بزراير الموافقة والرفض والتبديل، وتنبيهات البرنامج.');
  });

  bot.on('callback_query:data', async (ctx) => {
    const match = BUTTON.exec(ctx.callbackQuery.data);
    if (!match) return void (await ctx.answerCallbackQuery());
    const [, action, idText, revisionText] = match as unknown as [string, string, string, string];
    const id = Number(idText);
    const revision = Number(revisionText);

    if (action === 'ask-reject' || action === 'back') {
      const post = posts.get(id);
      if (!post || post.revision !== revision) return void (await ctx.answerCallbackQuery({ text: `البوست ${id} اتغيّر: بص على آخر رسالة ليه` }));
      await ctx.answerCallbackQuery();
      await ctx.editMessageReplyMarkup({ reply_markup: action === 'back' ? buttons(post) : confirmReject(post) });
      return;
    }

    let text: string;
    try {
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

  bot.catch((err) => log.error(`Telegram: ${problem(err.error)}`));

  let stopped = false;
  let again: NodeJS.Timeout | undefined;
  /** Starts taking presses; a start that fails (no network for long, a wrong token) is logged and tried again later */
  function start(): void {
    bot
      .start({ allowed_updates: ['message', 'callback_query'], onStart: (me) => log.info(`Telegram bot @${me.username} started`) })
      .catch((err: unknown) => {
        if (stopped) return;
        log.error(`Telegram bot could not take presses; trying again in 5 minutes: ${problem(err)}`);
        again = setTimeout(start, START_AGAIN_MS);
        again.unref();
      });
  }

  return {
    bot,
    start,
    offer,
    /** Sends the admin an alert in every chat; a chat it cannot reach is logged (overview §1) */
    async alert(text: string): Promise<void> {
      const message = `⚠️ ${text}`;
      for (const chat of chats) {
        try {
          await bot.api.sendMessage(chat, message.length > TEXT_LIMIT ? message.slice(0, TEXT_LIMIT) : message);
        } catch (err) {
          log.error(`Telegram: an alert could not be sent to chat ${chat}: ${problem(err)}`);
        }
      }
    },
    /** Stops taking presses and waits for a sync still going */
    async stop(): Promise<void> {
      stopped = true;
      clearTimeout(again);
      if (bot.isRunning()) await bot.stop();
      await syncing;
    },
  };
}
