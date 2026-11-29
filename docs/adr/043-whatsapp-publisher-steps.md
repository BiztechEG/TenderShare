# ADR-043: How the WhatsApp publisher drives WhatsApp Web, and when an update counts as sent

- Status: accepted
- Date: 2026-11-29
- Cards: PUB-05

## Context

PUB-05 publishes to a WhatsApp channel through the program's browser profile (ADR-040). It shares LinkedIn's browser, screenshot and failure rules (ADR-042).

On 2026-11-29 the supervisor linked a test account by its QR code with `npm run browser:login -- whatsapp` and gave a test channel, "Test Chanel". Claude read WhatsApp Web through that profile in three ways:
- first without sending: the channel pane, the attach menu and the photo preview, with a caption typed and then discarded;
- then one real update, sent with the supervisor's OK through this publisher.

What was read:

- **The page:** `<html lang>` is `en` and every name is in English. After the chats load, a "Channels" button shows a navigation named "Channel list", where each channel is listed by its name. An open channel has a banner button "Channel info <name>". For an admin, the channel also has a textbox "Type a message to <name>" and an "Attach" button.
- **The attach menu:** "Attach" opens menu items, among them "Photos & videos", which opens a file chooser.
- **The preview:**
  - a tab "Open photo, <file name>, item 1 of 1";
  - a caption editor "Add a caption", focused at once;
  - a button "Send 1 selected".
- **Typing the caption:** Enter in the caption sends. Shift+Enter makes a new paragraph, and inserted text keeps its characters. Escape asks "Discard selection?".
- **After Send:**
  - The preview closes.
  - The update shows in the channel as a row with the caption and an image named `wds-ic-status-pending`.
  - Some seconds later that image becomes `wds-ic-delivered`, and the row says "Sent".
  - The first real run returned while the update was still pending: it looked for an icon the page does not have. In the program the browser closes as soon as the publisher returns, so an update could be left uploading.
- **The update's link:** WhatsApp Web shows none. Its "Copy link" buttons write to the system clipboard, which is the admin's own clipboard on this machine.

## Decision

- **Setting:** `WHATSAPP_CHANNEL`, the channel's name exactly as WhatsApp shows it (one line, at most 100 characters). Empty means nothing is published on WhatsApp.
- **Steps:**
  1. Check the caption (1024 characters at most, WhatsApp's limit on a photo's caption) and the image.
  2. Open WhatsApp Web and wait up to a minute for the chats.
     - A QR code page means the link to the phone ran out, and the alert says to run the login command.
     - A page not in English is refused, with where to change it.
  3. Open Channels, then the channel with that exact name.
     - A name that matches no channel is refused, naming `WHATSAPP_CHANNEL`.
     - A channel without the message box is refused: the account is not its admin.
  4. Attach, Photos & videos, then the image. Wait for its tab in the preview.
  5. Type the caption line by line, with Shift+Enter between lines and never Enter. Check that it reads back the same, ignoring spaces, and that the image is still there. Wait for an enabled Send.
  6. Wait until Send can be clicked at once (a Playwright `trial` click), read where it is, and read the channel's updates again. Then ask the kill switch. Then, with nothing that could wait, check that Send is still the top element at its point and enabled, and click there with the mouse (`publishClick`, shared with LinkedIn). A Send not clickable in time, or covered or disabled at that moment, gets no click and sent nothing. An error from the mouse click may have sent it (RV38-02, RV38-03, RV39-01, RV39-02). This replaces ADR-042's click rule (step 6) for LinkedIn too: a click timeout after the kill switch is no longer taken as nothing sent.
  7. Wait for the preview to close and for this update to show `wds-ic-delivered`. Only then is it `published`. This update is the channel's newest one (`#main [data-id]`), with an id the channel did not have before Send, whose text holds the caption's start once emoji and spaces are left out. WhatsApp shows each emoji as an image, and the real captions start with one (RV38-01).
- **Names in one table:** every role and name lives in `WHATSAPP_UI`, in English only.
- **The link:** WhatsApp Web's address stands in for the update's link. The program never uses the clipboard.
- **Failures and pauses:** the same as ADR-042:
  - before Send, `NothingPublished` (the target becomes `failed`);
  - after Send, `MayHavePublished` (the target becomes `unknown`);
  - each failure leaves a screenshot named `whatsapp-<target>-<time>.png`;
  - 2 to 6 seconds pass between the steps, and nothing is ever retried.

## Consequences

- An update that stays pending for a minute after Send is `unknown`, with a screenshot. WhatsApp may still send it later, so the admin checks the channel before posting it again.
- The board shows WhatsApp Web's address, not the update's own link.
- The account that runs the program must keep WhatsApp Web in English and stay an admin of the channel.
- Renaming the channel stops publishing until `WHATSAPP_CHANNEL` follows it.
- WhatsApp's terms forbid sending by automated means, so the account may be restricted. Meta's WhatsApp Business Platform documents no way to post to a channel (searched on 2026-11-29; the services that offer it drive WhatsApp Web the same way), so there is no official API to move to. Posting stays at one update a day plus the archive (ADR-039), with a person's pauses.
