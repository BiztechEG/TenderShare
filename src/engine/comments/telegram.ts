import { GrammyError } from 'grammy';
import type { Chat, Message } from 'grammy/types';
import type { Logger } from '../logger.ts';
import { messageLink } from '../publish/telegram.ts';
import { type CommentStore, type FindTarget, NotSetUp, type Thread } from './store.ts';

/** What the comments ask Telegram, as grammY's `Api` does: the group's set-up, and deleting a comment (ENG-03) */
export interface TelegramChats {
  getMe(): Promise<{ id: number }>;
  getChat(chat: string | number): Promise<{ id: number; linked_chat_id?: number | undefined }>;
  getChatMember(chat: string | number, user: number): Promise<{ status: string }>;
  deleteMessage(chat: string | number, messageId: number): Promise<unknown>;
}

export interface TelegramCommentsOptions {
  api: TelegramChats;
  /** The channel the posts go to: `@name` or its ID (`-100…`) */
  channel: string;
  /** The admin's chats: a comment from one of them is the admin's, left out */
  adminIds: readonly string[];
  store: CommentStore;
  findTarget: FindTarget;
  log: Logger;
}

/** Telegram's own account, which posts the channel's automatic forwards in the group */
const TELEGRAM_SERVICE = 777000;

export type TelegramComments = ReturnType<typeof telegramComments>;

/**
 * The comments on the channel's posts (ENG-01, ADR-078). Telegram keeps them in the channel's discussion group: each
 * channel post comes there as an automatic forward, and its comments are the replies in that forward's thread. The bot,
 * an admin of the group, gets them as updates; only those threads are read, each tied to its channel post.
 */
export function telegramComments({ api, channel, adminIds, store, findTarget, log }: TelegramCommentsOptions) {
  // Learnt at each check; until the first, the channel is known by the setting and the group by its kept threads.
  let channelId: string | null = /^-\d+$/.test(channel) ? channel : null;
  let groupId: string | null = null;
  let botId: number | null = null;

  const isChannel = (chat: Chat): boolean => {
    if (channelId !== null) return String(chat.id) === channelId;
    return chat.type === 'channel' && chat.username !== undefined && `@${chat.username}`.toLowerCase() === channel.toLowerCase();
  };

  /** The channel post a message is the automatic forward of; null for any other message */
  function channelPostOf(message: Message): Omit<Thread, 'chatId' | 'messageId'> | null {
    const origin = message.forward_origin;
    if (!message.is_automatic_forward || origin?.type !== 'channel' || !isChannel(origin.chat)) return null;
    return { channelId: String(origin.chat.id), channelUsername: origin.chat.username ?? null, channelMessageId: origin.message_id };
  }

  /** The program's own messages, the admin's, and those sent as the channel or as the group are no comments */
  function leftOut(message: Message, chatId: string): boolean {
    const from = message.from?.id;
    if (from !== undefined && (from === botId || from === TELEGRAM_SERVICE || adminIds.includes(String(from)))) return true;
    const sender = message.sender_chat;
    return sender !== undefined && (String(sender.id) === chatId || isChannel(sender));
  }

  /** The comment's text: its text or caption, a sticker's emoji, or empty for a photo, a voice note…; null for a service message */
  function contentOf(message: Message): string | null {
    const text = message.text ?? message.caption;
    if (text !== undefined) return text;
    if (message.sticker) return message.sticker.emoji ?? '';
    const media = message.photo ?? message.video ?? message.animation ?? message.voice ?? message.video_note ?? message.document ?? message.audio;
    return media ? '' : null;
  }

  /** The program's post the message comments on, and the comment it answers: by its thread, or the comment it replies to */
  function postOf(message: Message, chatId: string): { targetId: number; postId: number; parentId: string | null } | null {
    const replied = message.reply_to_message;
    const rootId = message.message_thread_id ?? replied?.message_id;
    if (rootId === undefined) return null;
    const parentId = replied && replied.message_id !== rootId ? `${chatId}:${replied.message_id}` : null;
    const thread = store.thread(chatId, rootId);
    if (thread) {
      const chat = { id: Number(thread.channelId), username: thread.channelUsername ?? undefined };
      // The post's link as published: by the channel's name, or its private link when it had none then.
      const on = findTarget([messageLink(chat, thread.channelMessageId), messageLink({ id: chat.id }, thread.channelMessageId)]);
      return on && { ...on, parentId };
    }
    // A reply to a kept comment that came with no thread.
    if (replied) {
      const parent = store.postOf('telegram', `${chatId}:${replied.message_id}`);
      if (parent) return { ...parent, parentId: `${chatId}:${replied.message_id}` };
    }
    return null;
  }

  return {
    /**
     * A message from a group the bot is in. Keeps a channel post's thread, and a comment in one on the program's posts;
     * true when the group is the channel's discussion group, so its other messages are left out quietly.
     */
    take(message: Message): boolean {
      const chatId = String(message.chat.id);
      const post = channelPostOf(message);
      if (post) {
        store.keepThread({ chatId, messageId: message.message_id, ...post });
        return true;
      }
      // A reply to a channel post whose forward was missed (the program was off for over a day, say) opens its thread:
      // only the channel's discussion group gets its automatic forwards.
      const replied = message.reply_to_message;
      const repliedPost = replied ? channelPostOf(replied) : null;
      if (replied && repliedPost) store.keepThread({ chatId, messageId: replied.message_id, ...repliedPost });
      else if (chatId !== groupId && !store.isThreadChat(chatId)) return false;
      if (leftOut(message, chatId)) return true;
      const text = contentOf(message);
      if (text === null) return true;
      const on = postOf(message, chatId);
      if (!on) return true;
      const from = message.sender_chat ?? message.from;
      const name = authorOf(message);
      const kept = store.keep({
        platform: 'telegram',
        commentId: `${chatId}:${message.message_id}`,
        targetId: on.targetId,
        postId: on.postId,
        parentId: on.parentId,
        authorId: from ? String(from.id) : null,
        authorName: name,
        text,
        createdAt: new Date(message.date * 1000).toISOString(),
      });
      if (kept) log.info(`Telegram: a comment on post ${on.postId} kept`);
      return true;
    },
    /**
     * Checks the channel has a discussion group with the bot an admin there: NotSetUp when not. Learns the group, so
     * its messages are known before any thread is kept.
     */
    async check(): Promise<void> {
      const chat = await ask(() => api.getChat(channel), `القناة ${channel}`);
      channelId = String(chat.id);
      if (chat.linked_chat_id === undefined) {
        groupId = null;
        throw new NotSetUp('القناة مش مربوطة بجروب مناقشة، فمفيش تعليقات عليها: من إعدادات القناة اربطها بجروب (Discussion) وخلّي البوت أدمن فيه');
      }
      groupId = String(chat.linked_chat_id);
      botId ??= (await ask(() => api.getMe(), 'البوت')).id;
      const me = botId;
      let status: string;
      try {
        status = (await api.getChatMember(groupId, me)).status;
      } catch (err) {
        // Refused: the bot is not in the group.
        if (!(err instanceof GrammyError)) throw err;
        status = 'left';
      }
      if (status !== 'administrator' && status !== 'creator') {
        throw new NotSetUp('البوت مش أدمن في جروب المناقشة بتاع القناة، فمش بيشوف التعليقات: اعمله أدمن هناك');
      }
    },
  };
}

/** The name the comment was written under: a chat's title (sent as another channel), or the person's name or @username */
function authorOf(message: Message): string | null {
  const chat = message.sender_chat;
  if (chat) return ('title' in chat ? chat.title : undefined) ?? null;
  const person = message.from;
  if (!person) return null;
  return [person.first_name, person.last_name].filter(Boolean).join(' ') || person.username || null;
}

/** Telegram's refusal is NotSetUp (a wrong channel, the bot not in it); a network failure is tried again next time */
async function ask<T>(run: () => Promise<T>, what: string): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof GrammyError) throw new NotSetUp(`تليجرام رفض يقرا ${what}: ${err.description}`);
    throw err;
  }
}
