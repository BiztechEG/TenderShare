# ADR-070: Alerts are kept until Telegram takes them, and never sent twice

- Status: accepted
- Date: 2026-12-09
- Cards: APR-11, APR-02, APR-12

## Context

The approval bot (APR-02) sent each alert once: a chat it could not reach was logged and the alert was gone. On
2026-12-09 the Wi-Fi was down from about 08:00 to 11:30 and nine alerts were lost (two on 2026-12-06); every log line
read "Network request for 'sendMessage' failed!", grammY's `HttpError`, whose cause was a DNS failure. The supervisor
chose (S21, 2026-12-09) that such alerts are kept and sent once Telegram answers again, in order, saying when they
happened, kept over a restart, and that an alert is sent once per chat: a send whose answer was lost is not repeated by
itself. The card's assumptions: tried every minute, and alerts kept more than 24 hours go in one summary message.

A failed send is not always a send Telegram did not get: a connection cut or a timeout after the request went out may
have delivered it. Repeating every failure would send some alerts twice; keeping none loses them all.

## Decision

- Every alert is written to the `alerts` table (engine schema step 6), one row per admin chat, `waiting`, with the moment
  it happened, before it is sent. A send marks its rows `sending` first, then `sent`.
- A failure is tried again (`waiting`) only when Telegram surely did not take the message: Telegram answered with an
  error (`GrammyError`: a refused chat, `429`, its own error), or no connection was made (`HttpError` whose cause has
  the code `ENOTFOUND`, `EAI_AGAIN`, `ECONNREFUSED`, `ENETUNREACH`, `EHOSTUNREACH` or `ENETDOWN`). The first such failure
  of a chat is logged once until a send to it works.
- Any other failure (a cut connection, grammY's timeout, an answer that cannot be read) marks its rows `unknown`: logged
  with the alert's text, never sent again by itself. A row found `sending` at start (the program stopped during the
  send) becomes `unknown` the same way.
- The kept alerts of each chat go in the order they happened, at once after a new alert and every minute
  (`ALERT_JOB`, apart from the posts' job so a slow one never holds the other); a chat stops at its first failure, so
  none goes ahead of an older one. One round runs at a time, and none after the bot stops.
- An alert sent a minute or more after it happened starts "تنبيه متأخر، حصل <date time>"; two or more kept more than 24
  hours go first in one summary message, each with its time, cut to Telegram's limit with "(الباقي في اللوج)".
- After a round that sent alerts that had waited, the log says how many, since when, and when they went out.
- Only the chats in `TELEGRAM_CHAT_IDS` are sent to; rows of a chat taken off the settings stay and are not sent.

## Consequences

- An outage or a restart no longer loses an alert; the admin learns what happened while the network was down.
- An alert is never sent twice by the program, at the price of an `unknown` one the admin may not have got: it is in
  the log only. A network that fails after the connection is made (a timeout, `ETIMEDOUT`) counts as unknown too.
- A chat Telegram keeps refusing (the bot blocked) keeps its alerts and is tried every minute; they arrive as a summary
  once it works.
- Every alert, sent or not, stays in the database (a few a day).
- APR-12's reminder goes through the same alerts.
