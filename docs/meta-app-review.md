# Meta App Review for the message replies (ENV-08)

What the supervisor sends Meta to get **Advanced Access** for `pages_messaging` and `instagram_manage_messages` on the
app TenderPublisher. With Standard Access ("Ready for testing") a reply reaches only people with a role on the app;
anyone else gets `(#551) This person isn't available at the moment` (ENG-05, ADR-081).

Nothing else needs review now: the comments (read, reply, hide) work on the page with Standard Access.

## 1. Before submitting

- **One call in 30 days:** the permission's count in **App Review > Permissions and features** must be above 0. A reply
  the admin approved to someone with a role on the app counts; the count can take up to 24 hours to show.
- **Business Verification** of the company (Meta Business Suite > Settings > Business info), if the dashboard asks
  for it.
- **App Settings > Basic:** the privacy policy URL (`https://tenderegypt.com/privacy-policy`), a data deletion
  instructions URL (`https://tenderegypt.com/privacy-policy#social-messages`, the privacy policy's paragraph on the
  Page messages, ENV-09, ADR-089: submit only once it is live), the app icon, the category and a contact email.
- **A tester for the screencast:** add a colleague as **Tester** under **App roles** (they accept it at
  developers.facebook.com). Until the review passes, only such a person gets the replies, so the recording uses them.
- **Instagram:** in the Instagram app, Settings > Messages and story replies > Message controls (or Connected tools):
  **Allow access to messages** on.

## 2. How the app uses `pages_messaging` (paste into the form)

> TenderPublisher is an internal tool of Tender Egypt (tenderegypt.com), a tenders website. It runs on the company
> admin's computer and is used only for our own Facebook Page, Tender Egypt.
>
> People who see our tender posts often message the Page to ask about a tender or about subscribing. Every few
> minutes the app reads the Page's Messenger conversations from the last 24 hours (Conversations API). Each new message
> is shown to our admin in a private Telegram chat, with a suggested reply: a short thank-you for a thank-you, or, for
> a question about a tender linked from our website, an answer built from that tender's public data on our site. Any
> other message is passed to the admin to answer.
>
> No reply is ever sent automatically. A reply is sent only after the admin approves it (or writes it), and only as a
> response to a message the person sent us within the last 24 hours (`messaging_type=RESPONSE`). The app never starts
> a conversation, never sends promotions or broadcasts, and never messages anyone who did not write to the Page first.
>
> To sort a message and draft its suggested reply, its text is sent to an AI service (OpenAI's API), with the public
> data and link of the tender it links to; nothing else about the person is sent (not their name or ID). Messages are stored only on the admin's computer, to avoid answering one twice, and are
> not shared with anyone else or used for anything but answering them. Without this permission our replies reach only people with a role on the app, so customers who write to the Page
> get no answer from us.

## 3. How the app uses `instagram_manage_messages` (paste into the form)

> The same tool, for our Instagram professional account linked to the Tender Egypt Page. Every few minutes it reads
> the account's direct messages from the last 24 hours (Conversations API, `platform=instagram`), shows each new
> message to our admin in a private Telegram chat with a suggested reply, and sends the reply only after the admin
> approves it or writes it, as a response within 24 hours of the person's message. It never starts a conversation or
> sends promotions. A message's text, with the public data and link of the tender it links to, is sent to an AI
> service (OpenAI's API) only to sort it and draft the suggested reply; nothing else about the person is sent. Messages are stored only on the admin's computer and are not shared otherwise.

## 4. The screencast (one per permission, or one showing both)

Meta's reviewers read English: add English captions or a voice-over for each step, since the Telegram chat is in
Arabic. Record the screen in one go, about 1 to 2 minutes.

1. Show the program running on the admin's PC (the board at `http://127.0.0.1:4300`).
2. From the **tester's** account, send the Page a message on Messenger, for example "How do I subscribe?" or a link
   to a tender on tenderegypt.com with "Is this tender still open?".
3. Within 5 minutes the Telegram bot shows the message: caption "The admin sees the customer's message and a
   suggested reply".
4. Press **انشر الرد ✅** (or reply to the bot's message with your own text): caption "Nothing is sent until the admin
   approves it".
5. Show the reply arriving in the tester's Messenger: caption "The reply reaches the customer as a response to their
   message".
6. For `instagram_manage_messages`, the same with a direct message to the Instagram account.

## 5. After Meta answers

- **Approved:** the permission shows Advanced Access. Check it with a reply to someone with no role on the app; the log
  says `Message replies: reply N sent`, with no `(#551)`. Remove the tester role if not needed.
- **Refused:** Meta says why in **App Review > Requests**. The card log records it; the answer and the next try go on
  ENV-08.
