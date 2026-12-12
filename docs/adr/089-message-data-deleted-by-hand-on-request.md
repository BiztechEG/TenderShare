# ADR-089: A person's message data is deleted by hand on request, told in the site's privacy policy

- Status: accepted
- Date: 2026-12-12
- Cards: ENV-08, ENV-09

## Context

Meta's App Review for `pages_messaging` and `instagram_manage_messages` (ENV-08) asks for a privacy policy URL and a
data deletion instructions URL. Review batch 105 (RV105-02) found that `docs/meta-app-review.md` names that URL but no
instructions exist: the program keeps each message's text and its sender's ID in the `messages` table with no time
limit, and has no way to delete one person's data. The site's privacy policy (`/privacy-policy`) gives a general right
to delete one's data but says nothing about the Page's messages or the AI service they go to. The supervisor chose
(2026-12-12) a paragraph in the privacy policy only, with no change to the program.

## Decision

- The site's privacy policy gets a paragraph, in both systems (ADR-003): messages and comments sent to the company's
  Facebook Page and Instagram account are read by an internal tool to answer them; their text, with the public data of
  a tender they link to, goes to an AI service (OpenAI's API) to sort them and draft a reply; they are kept on the
  company's computer to avoid answering twice; a person asks to have them deleted by a message to the Page or by the
  site's contact email, and they are deleted within 30 days (ENV-09).
- That paragraph's address on `https://tenderegypt.com/privacy-policy` is the data deletion instructions URL given to
  Meta, and the policy itself the privacy policy URL.
- A request is carried out by hand: the person's rows in `messages`, `message_replies` and their comments are deleted
  from the database. The program gets no retention limit and no delete button now.

## Consequences

- ENV-08 is submitted only after ENV-09 is live on the site Meta's reviewers read (`tenderegypt.com`).
- Message texts stay in the database, and in its backups, until someone asks; a backup made before a deletion still
  holds the deleted rows until it ages out.
- A retention limit or a delete button, if Meta or a request load asks for one later, is a new card and a new ADR.
