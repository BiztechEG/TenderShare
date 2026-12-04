# ADR-055: WhatsApp Web still loading is reloaded once within the same attempt

- Status: accepted
- Date: 2026-12-04
- Cards: FIX-11

## Context

On 2026-12-04 at 17:00, post 15 went out on Telegram, Facebook, Instagram and LinkedIn, but not on WhatsApp: WhatsApp Web stayed on its loading page (logo, empty progress bar, no styles) for the whole 60-second wait, and the attempt failed with a raw Playwright timeout. The phone link was fine (no QR code), and the four WhatsApp posts before it went out. The program's browser also took about three minutes to get to the WhatsApp page after LinkedIn, with nothing in the log to say where the time went. ADR-016 says a browser publisher is never retried by itself. The supervisor chose on 2026-12-04 to reload the page once inside the same attempt, rather than add an automatic second attempt.

## Decision

- When WhatsApp Web has shown neither its chats nor its QR code after `WHATSAPP_WAITS.load` (60 s), the publisher reloads the page once and waits the same time again. This is part of the same attempt: nothing has been typed or sent before Send, so a reload cannot publish twice.
- If it is still loading after the reload, the attempt fails as nothing published, with a screenshot and a plain message ("واتساب ويب فضل بيحمّل … حتى بعد reload مرة"); there is no third load and no automatic retry (ADR-016 stands).
- The log says how long the program's browser took to open, how long WhatsApp Web took to load, and when it was reloaded, so the next slow run shows where its time went.

## Consequences

- A WhatsApp attempt can now take up to about 2.5 minutes before it gives up (two loads of 60 s, plus opening the page twice).
- ADR-016 is not changed: browser publishers still make one attempt, and any failure after Send is still "may have published".
- LinkedIn is unchanged; it gets the same reload only if it is seen stuck the same way (a new card).
