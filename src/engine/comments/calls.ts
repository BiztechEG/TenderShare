import { GrammyError } from 'grammy';
import type { Graph, GraphAnswer } from '../publish/graph.ts';
import { NothingPublished } from '../publish/publisher.ts';
import { telegramNotConnected } from '../telegram/bot.ts';

/** The platform never got the call (no network, too many requests): tried again at the next round (ENG-02, ENG-03) */
export class NotReached extends Error {}
/** The platform refused the call: nothing was done */
export class Refused extends Error {}

/** A Telegram message's ID as the comments keep it, "<group chat>:<message>" */
export function telegramMessage(id: string): { chat: string; message: number } {
  const at = id.lastIndexOf(':');
  return { chat: id.slice(0, at), message: Number(id.slice(at + 1)) };
}

/** Telegram's answer to deleting a message that is not there any more; a chat not found is a refusal (RV96-01) */
export function telegramGone(err: unknown): boolean {
  return err instanceof GrammyError && err.error_code === 400 && /message to delete not found/i.test(err.description);
}

/** A failed Telegram call as NotReached or Refused; any other error is left as it is (its answer was lost) */
export function telegramFailure(err: unknown): unknown {
  if (err instanceof GrammyError) return err.error_code === 429 ? new NotReached(`تليجرام: ${err.description}`) : new Refused(`تليجرام رفض: ${err.description}`);
  if (telegramNotConnected(err)) return new NotReached(`تليجرام مش بيرد: ${err instanceof Error ? err.message : String(err)}`);
  return err;
}

/**
 * One Graph call: NotReached when it never reached Meta, Refused on Meta's refusal, a plain error when it may have
 * been done (a lost answer, a 5xx).
 */
export async function askMeta(graph: Graph, path: string, body?: FormData | 'DELETE'): Promise<GraphAnswer> {
  let answer: GraphAnswer;
  try {
    answer = await graph.request(path, body);
  } catch (err) {
    if (err instanceof NothingPublished) throw new NotReached(err.message);
    throw err;
  }
  if (!answer.ok) {
    const refused = graph.refused(answer);
    throw refused ? new Refused(refused.message) : graph.failed(answer);
  }
  return answer;
}
