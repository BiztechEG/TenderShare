# ADR-047: Instagram goes out with Facebook switched off, and the day waits while every platform is off

- Status: accepted
- Date: 2026-11-30
- Cards: APR-07

## Context

Review batch 50 of APR-07 found two cases that ADR-046 does not settle. The supervisor decided both on 2026-11-30. ADR-046 stays in force; this ADR adds to it.

- **Instagram and Facebook's switch:** Instagram needs a public link to the image. The program uploads it first as an unpublished photo of the Facebook page, which nobody sees on the page (ADR-006). ADR-046 says "nothing is sent to that platform" when it is off. With Facebook off and Instagram on, that upload still goes to Facebook (RV50-01).
- **Every platform off when the day is made:** the day's posts are made once, after the fetch. With every platform off, the day was marked done with no posts. Turning a platform on later made nothing that day. The archive post already waited instead (RV50-02).

## Decision

- **Instagram goes out with Facebook switched off.** The unpublished upload to the page is how Instagram gets its image. It publishes nothing on Facebook, so it is not stopped by Facebook's switch. Instagram's own switch stops all of it, the upload included.
- **The day waits while every platform is off.** When no platform the day posts on is on, the day's posts are not made and the day is not marked done. This is checked before the images are made and again before they are saved. The day's job runs every 15 minutes, and its first run after a platform is turned on makes the posts for the times still open. Once the day is made, ADR-046's rule holds: a platform off is left out, and turning it on later does not add it.

## Consequences

- Instagram can be tested on its own with Facebook switched off.
- A Facebook switched off still receives Instagram's unpublished photos. They are not shown on the page.
- An admin who switches everything off overnight and turns a platform on at noon still gets that day's afternoon posts. The digest is made only if its 09:00 approval is still open.
- The day's job logs once a day that the posts wait, not at every run. The archive post does the same.
