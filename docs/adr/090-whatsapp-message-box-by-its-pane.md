# ADR-090: The WhatsApp publisher finds the message box in the channel's pane, not by the channel's name

- Status: accepted
- Date: 2026-12-13
- Cards: FIX-21

## Context

ADR-043 (step 3) takes the channel's message box as the textbox named "Type a message to <WHATSAPP_CHANNEL>", and a channel without it as one the account is not an admin of. On 2026-12-12 the channel was renamed from "Test Chanel" to "مناقصات مصر | Tender Egypt", and `WHATSAPP_CHANNEL` followed. Every WhatsApp post since failed with "الحساب ده مش أدمن على القناة", though the screenshots show the admin's box.

Read on 2026-12-13 through the program's profile, nothing typed or sent: the channel list and the "Channel info <name>" button carry the new name, but the message box is still "Type a message to Test Chanel" (placeholder "Type an update"), the only textbox in `#main`, with "Attach" beside it. WhatsApp Web did not update that label after the rename.

Decided by Claude within FIX-21, as the fix of a bug; the supervisor approves it with the card's pull request.

## Decision

- The message box is a textbox inside the open channel's pane (`#main`) whose name starts with "Type a message to ", whatever name follows. The channel itself is still opened by its exact name and checked by its "Channel info <name>" button, so the pane is this channel's.
- A pane with no such box within the step's wait still publishes nothing. The alert says the box was not found, most likely because the account is not the channel's admin, or because WhatsApp changed its page, and points to the screenshot.
- This replaces only the message box lookup of ADR-043's step 3. The rest of ADR-043 and ADR-066 stands.

## Consequences

- A rename of the channel needs only `WHATSAPP_CHANNEL` to follow it, whatever WhatsApp keeps on the box.
- A textbox with that start of name outside the channel's pane is never taken for the box.
- If WhatsApp renames the box itself, the publisher stops before anything is typed, with the screenshot; `WHATSAPP_UI.composer` is the one place to change.
