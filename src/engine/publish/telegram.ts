import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Api, type ApiClientOptions, GrammyError, HttpError, InputFile } from 'grammy';
import { checkCaptionFits, NothingPublished, notSentCode, type Publisher } from './publisher.ts';

export interface TelegramPublisherOptions {
  /** The bot's token; a secret, never logged */
  token: string;
  /** The channel: `@name`, or its ID (`-100…`); the bot is an admin there with posting rights only */
  channel: string;
  /** grammY's own settings; the tests give a fetch that answers for Telegram */
  client?: ApiClientOptions;
}

/**
 * The Telegram channel's publisher (PUB-01): a post with an image goes out with `sendPhoto` and its Telegram caption, a
 * post with none (the digest) as a text message. Gives back the message's link.
 */
export function createTelegramPublisher({ token, channel, client }: TelegramPublisherOptions): Publisher & { api: Api } {
  const api = new Api(token, { timeoutSeconds: 120, ...client });
  const hide = (text: string) => text.split(token).join('<token>');
  /** The channel as Telegram names it, asked once (APR-15): a link is checked against it before its delete */
  let chat: Promise<{ id: number; username?: string | undefined }> | undefined;
  const channelChat = () => {
    chat ??= api.getChat(channel).catch((err: unknown) => {
      chat = undefined;
      throw err;
    });
    return chat;
  };

  return {
    /** grammY's client; the tests answer for Telegram on it */
    api,
    async publish({ post }) {
      const caption = post.captions.telegram ?? '';
      checkCaptionFits('telegram', caption, Boolean(post.image));
      try {
        if (post.image) {
          let image: Buffer;
          try {
            image = readFileSync(post.image);
          } catch {
            throw new NothingPublished(`صورة البوست مش موجودة أو مش بتتقري: ${post.image}`);
          }
          const sent = await api.sendPhoto(channel, new InputFile(image, path.basename(post.image)), { caption });
          return messageLink(sent.chat, sent.message_id);
        }
        const sent = await api.sendMessage(channel, caption, { link_preview_options: { is_disabled: true } });
        return messageLink(sent.chat, sent.message_id);
      } catch (err) {
        if (err instanceof NothingPublished) throw err;
        // Telegram answered with an error: it published nothing (ADR-016).
        if (err instanceof GrammyError) throw new NothingPublished(`تليجرام رفض: ${hide(err.description)}`);
        if (err instanceof HttpError && notSentCode(err.error)) throw new NothingPublished(`تليجرام مش بيرد (${notSentCode(err.error)})`);
        // A timeout or a lost answer: it may have gone out.
        throw new Error(hide(err instanceof Error ? err.message : String(err)));
      }
    },
    async remove({ link }) {
      const id = Number(/\/(\d+)$/.exec(link)?.[1]);
      if (!Number.isSafeInteger(id)) return false;
      try {
        // Only a message of this channel, by the very link its publish gave (APR-15).
        if (messageLink(await channelChat(), id) !== link) return false;
        await api.deleteMessage(channel, id);
        return true;
      } catch (err) {
        if (err instanceof GrammyError) {
          if (/message to delete not found/i.test(err.description)) return true;
          if (/message can't be deleted/i.test(err.description)) throw new Error('تليجرام مش بيسيب البوت يمسح رسالة عدّى عليها أكتر من 48 ساعة');
          throw new Error(`تليجرام رفض: ${hide(err.description)}`);
        }
        if (err instanceof HttpError) throw new Error('تليجرام مش بيرد');
        throw new Error(hide(err instanceof Error ? err.message : String(err)));
      }
    },
  };
}

/** The message's link: the channel's name when it has one, else its private link; the published post's ID (PUB-01) */
export function messageLink(chat: { id: number; username?: string | undefined }, messageId: number): string {
  if (chat.username) return `https://t.me/${chat.username}/${messageId}`;
  // A channel's ID is -100 then the number its private links use.
  return `https://t.me/c/${String(chat.id).replace(/^-(100)?/, '')}/${messageId}`;
}
