# ADR-042: How the LinkedIn publisher drives the page, and what a browser failure leaves behind

- Status: accepted
- Date: 2026-11-29
- Cards: PUB-04, PUB-05

## Context

PUB-04 publishes to the LinkedIn company page through the program's browser profile (ADR-040, ADR-041). The supervisor logged in to a test account on 2026-11-29 with `npm run browser:login -- linkedin`. Claude then read the real admin page and composer of the test page through that profile, filled the composer with a caption and an image, and discarded it without clicking Post. Read that way:

- `linkedin.com/company/<number>/admin/page-posts/published/` has a "Start a post" button. Its composer is a dialog named "Create post modal" and already posts as the page ("Post to Anyone").
- The caption goes into a Quill editor named "Text editor for creating content". Inserted text keeps its paragraphs, and hashtags are recognized.
- "Add media" opens a file chooser, then an image "Editor" dialog with "Next". After it, the composer shows an "Image preview" and enables "Post".
- Dismissing a filled composer asks "Save this post as a draft?". "Discard" leaves nothing behind.
- A link in the caption makes LinkedIn build a link preview a few seconds later. The preview takes the place of the media button, since a post has a link preview or an image, not both. Found by the first real run, which stopped before Post. With the image added first, the caption's link makes no preview and the image stays.

Every name is read in English, from a page whose `<html lang>` is `en`. What LinkedIn shows after Post can only be read on a real post, which waits on the supervisor's OK.

ADR-016 asks for a screenshot with every browser failure. The `post_targets.screenshot` column has existed since the first schema, but nothing filled it.

## Decision

- **Setting:** `LINKEDIN_PAGE_ID`, the page's number from its admin link. Empty means nothing is published on LinkedIn.
- **One browser, one work at a time:** `createBrowser` opens the profile off the screen for each post, runs it, and closes it. LinkedIn and WhatsApp share it, so two posts due in the same minute wait in turn instead of opening the profile twice. A profile that will not open publishes nothing.
- **Steps:**
  1. Check the caption (3000 characters at most) and the image.
  2. Open the admin posts page. A page off `/company/<number>/admin` means the login ran out, and the alert says to run the login command. A page whose language is not English is refused, with where to change it.
  3. Start a post.
  4. Add the image, then Next, and wait for its preview. The image goes in before the caption because of the link preview.
  5. Insert the caption and check that it reads back the same, ignoring spaces. Check that the image is still there, and wait for an enabled Post.
  6. Ask the kill switch right after Post is ready. Click Post, waiting at most a second, so a click never lands after the switch went on (RV37-01). A click that could not land sent nothing. Then wait for the composer to close, which is taken as LinkedIn's acceptance.
- **Pauses:** 2 to 6 seconds pass between the steps.
- **Names in one table:** every role and name the publisher looks for lives in one table (`LINKEDIN_UI`), in English only. Arabic names would be guesses nobody has read, so the program asks for LinkedIn in English instead.
- **The link:** the publisher takes the `/feed/update/urn:li:…` link named "View post", in LinkedIn's notice (RV37-02). Failing that, it takes the newest post on the admin page that starts like the caption. Failing both, the admin posts page stands in: the post is out, so it is still `published`. The first real post checks this step.
- **What a failure leaves:**
  - before Post, `NothingPublished` (the target becomes `failed`);
  - after Post, `MayHavePublished` (the target becomes `unknown`).
  - Each failure takes a screenshot to `<DATA_DIR>/screenshots/linkedin-<target>-<time>.png`. It is saved in `post_targets.screenshot`, written to the target's event, and its path ends the alert.
  - The alert stays text: the admin opens the path on the same PC.

## Consequences

- A changed LinkedIn page fails before Post, with a screenshot, and publishes nothing. The fix is one line in `LINKEDIN_UI`.
- The account that runs the program must keep LinkedIn's language in English.
- A post may be recorded with the admin posts page as its link when LinkedIn shows neither the notice nor the post. The admin can correct it from the board.
- Sending the screenshot itself through the bot is left for later, when the alert can carry a photo.
- PUB-05 reuses the browser and the screenshot path.
