import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Api, type ApiClientOptions, GrammyError, HttpError, InputFile } from 'grammy';
import { NothingPublished, type Publisher } from './publisher.ts';

/** Telegram's limits: a photo's caption, and a message's text */
export const TELEGRAM_CAPTION_LIMIT = 1024;
export const TELEGRAM_TEXT_LIMIT = 4096;
/** Errors of a connection that never reached Telegram: nothing can have been sent */
const NOT_SENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH']);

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

  return {
    /** grammY's client; the tests answer for Telegram on it */
    api,
    async publish({ post }) {
      const caption = post.captions.telegram ?? '';
      try {
        if (post.image) {
          if (caption.length > TELEGRAM_CAPTION_LIMIT) {
            throw new NothingPublished(`الكابشن ${caption.length} حرف، وتليجرام بياخد ${TELEGRAM_CAPTION_LIMIT} بس مع الصورة: قصّره`);
          }
          let image: Buffer;
          try {
            image = readFileSync(post.image);
          } catch {
            throw new NothingPublished(`صورة البوست مش موجودة أو مش بتتقري: ${post.image}`);
          }
          const sent = await api.sendPhoto(channel, new InputFile(image, path.basename(post.image)), { caption });
          return link(sent.chat, sent.message_id);
        }
        if (caption.length > TELEGRAM_TEXT_LIMIT) throw new NothingPublished(`الرسالة ${caption.length} حرف، وتليجرام بياخد ${TELEGRAM_TEXT_LIMIT} بس: قصّرها`);
        const sent = await api.sendMessage(channel, caption, { link_preview_options: { is_disabled: true } });
        return link(sent.chat, sent.message_id);
      } catch (err) {
        if (err instanceof NothingPublished) throw err;
        // Telegram answered with an error: it published nothing (ADR-016).
        if (err instanceof GrammyError) throw new NothingPublished(`تليجرام رفض: ${hide(err.description)}`);
        if (err instanceof HttpError && NOT_SENT.has(code(err.error) ?? '')) throw new NothingPublished(`تليجرام مش بيرد (${code(err.error)})`);
        // A timeout or a lost answer: it may have gone out.
        throw new Error(hide(err instanceof Error ? err.message : String(err)));
      }
    },
  };
}

/** The message's link: the channel's name when it has one, else its private link */
function link(chat: { id: number; username?: string | undefined }, messageId: number): string {
  if (chat.username) return `https://t.me/${chat.username}/${messageId}`;
  // A channel's ID is -100 then the number its private links use.
  return `https://t.me/c/${String(chat.id).replace(/^-(100)?/, '')}/${messageId}`;
}

/** A network error's code, on it or on its cause (Node's fetch puts it there) */
function code(err: unknown): string | undefined {
  const e = err as { code?: unknown; cause?: { code?: unknown } } | null;
  const value = e?.code ?? e?.cause?.code;
  return typeof value === 'string' ? value : undefined;
}
