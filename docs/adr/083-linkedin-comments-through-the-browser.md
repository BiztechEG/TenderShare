# ADR-083: How the program reads, answers and deletes the comments on the LinkedIn page in its browser

- Status: accepted
- Date: 2026-12-11
- Cards: ENG-04

## Context

ADR-076 puts the LinkedIn company page's comments in the program's browser until PUB-09 brings the API: a small daily
cap with a human pause, the rest to the admin, and a security check, sign-in or restriction stopping all LinkedIn work.
How the page is read, what acts as the page, what "hide" means on LinkedIn and how the stop works were left to the card.
They were read on the real page on 2026-12-11, from a comment and a reply the supervisor wrote and the program then
deleted with their approval.

## Decision

- **Reading:** in the comments' check, through the shared browser (one use at a time, so never while a post is being
  published), each LinkedIn feed post of the last 7 days is opened by its link: a post under a day old at most every
  hour, an older one every 6 hours (kept in memory: all are read once after a start), at most 10 a check, the least
  recently read first. A post's turn is taken before it is opened, so one that fails waits its turn too; a check with
  no post due opens nothing and changes nothing (a problem told stays told until a read). Each comment is a
  `CommentComponentReference_<urn>` element; its URN (`urn:li:comment:(activity:…,<id>)`) is its ID, and its time is
  the ID's top bits (`id >> 22`, milliseconds since 1970). Left out: the page's own (the "Author" badge or the page's
  link), and the logged-in member's (the admin): a page with no link to the member's profile keeps nothing and is
  `NotSetUp` (RV99-01). A reply's parent is the comment it sits inside, when it does. A post
  whose page shows no post is passed over and logged once; a post with comments counted but none found means the page
  changed: told once, with its screenshot (`NotSetUp`, ADR-078); so is LinkedIn in another language than English
  (ADR-042) and no due post showing at all. The post's own link is read only from a feed link (`/feed/update/…`): a post
  whose link the publisher could not read (the admin posts page instead) is not read. A post page that does not load
  (the network, LinkedIn slow) is logged once and read again at the next check, with no alert, as ENG-01's platforms
  not reached are (RV99-02).
- **Acting as the page:** the browser's member comments as themself by default, so a reply or a delete first opens
  "Switch to different account" and picks the post's author (the page, named on the post's control menu).
- **Replying:** the comment's own Reply button opens an editor already holding a mention; the reply's text goes in
  after it, is read back, and its send button (beside the editor's photo button) is clicked through the publishers'
  click (`publishClick`): the kill switch, LinkedIn's switch and the cap are read right before it, with nothing awaited
  in between. The new reply's URN, found among the page's comments that were not there before, is kept so the admin's
  delete can remove it. Before the click nothing was sent (`Refused`, with a screenshot; the page not loading is
  `NotReached` and waits); after it, a failure is `unknown` (ADR-079).
- **Hiding is deleting:** LinkedIn has no hide, so a negative comment or spam is deleted as the post's author (its
  menu's Delete, then the dialog's Delete), as Telegram's are (ADR-080). The admin is told it is gone for good, its
  text kept in the program.
- **The daily cap:** `LINKEDIN_ACTIONS_PER_DAY` (5 by default, 0 to 50; 0 does none) counts the replies and deletes
  on a Cairo day, in `settings_state` (`linkedin actions`), taken right before each click inside the browser's turn, so
  two never take the last one. Over it:
  - a reply that would go by itself (`REPLY_APPROVAL=off`, ADR-075) goes to the admin instead, with the text it would
    have sent: the admin sends it as it is or changed (it goes once LinkedIn takes more) or answers on LinkedIn;
  - a reply the admin wrote or approved waits for the next Cairo day, logged once, and the admin's answer says so;
  - a delete is not tried and no browser opens: the admin is told to delete it by hand (`Refused`), as when LinkedIn
    refuses it.

  The admin's own delete of a reply from the bot is not counted. A 2 to 6 second pause comes before each page and each
  click.
- **The stop:** a sign-in page (`/login`, `/uas/`, `/authwall`, `/signup`), a security check (`/checkpoint/`) or a
  page headed with a security check, a verification or a restriction is `PlatformBlocked`, from the publisher and the
  comments alike. It turns LinkedIn's platform switch off (ADR-046), which holds publishing, replies, deletes and
  reads, and alerts once with the screenshot and the steps: stop the program, `npm run browser:login -- linkedin`,
  start it, then turn LinkedIn on from the board. A post being published goes back to `approved` and waits; nothing is
  tried again until the admin turns the switch on. Seen again while the switch is off, it is only logged.
- **Not seen yet:** the send button of a reply editor and the menu of another person's comment were not on the real
  page when it was read (only the page's own comment and reply were). They are named in one place
  (`LINKEDIN_COMMENT_UI`); a missing one fails safe: nothing is sent or deleted, and the admin is told with the
  screenshot.

## Consequences

- The LinkedIn comments get the same sorting, replies and approval as the other platforms, at a pace and a cap that
  look like a person.
- A LinkedIn block stops everything LinkedIn at once and waits for the admin, who sees why on the board's switch.
- Reading opens about a hundred post pages a day; the first live run with a comment from another account checks the
  reply's send button and the delete menu. PUB-09 replaces all of it with the API.
