---
id: APR
title: Approval
order: 12
kind: requirements
description: Requirements from docs/requirements.md, APR module. Nothing is published without the admin's approval (ADR-003).
---

## APR-01 · Approval board on localhost
> status: todo | priority: P0 | layer: ui, core | size: L | phase: 3 | depends: CNT-03

- [ ] Columns by state: waiting, approved, published, failed
- [ ] Each card shows the image, caption, time and platforms; caption, time and platforms can be edited
- [ ] Approve, reject, regenerate the image, swap the tender for another candidate
- [ ] Reachable only from the machine itself

#### Log
- 2026-11-23 [created]

## APR-02 · Telegram approval bot
> status: todo | priority: P0 | layer: core | size: M | phase: 3 | depends: APR-01

- [ ] After the 07:00 run it sends each post (image, caption, time) with approve, reject and swap buttons
- [ ] A press updates the same post the board shows
- [ ] Messages from chat IDs not in the settings are ignored

#### Log
- 2026-11-23 [created]

## APR-03 · No publishing without approval
> status: todo | priority: P0 | layer: core | size: S | phase: 3 | depends: APR-01

- [ ] Only an approved post can reach a publisher
- [ ] A scheduled post (`free`, `paid`, `digest`) not approved 30 minutes before its time is not published, and the admin is alerted; an archive post is published as soon as it is approved, until the end of its day, and dropped after (ADR-008)
- [ ] An approval is for one revision: an edit, regenerate or swap after approval puts the post back to waiting; a bot button of an older revision is refused; once a target is `publishing` or `published`, the post's tenders, caption and image cannot change and only an unpublished target can get a new time (docs/architecture/overview.md §2)
- [ ] An approval after the deadline is refused in the same transaction that would record it; at start, expiry runs before the board and the bot take actions
- [ ] Tests cover every rule above, including the board and the bot approving the same post at once, an archive post approved before and after the end of its day, an archive post given a new time on the next day (refused), an edit while a target is `publishing`, and a swap after one platform published

#### Log
- 2026-11-23 [created]

## APR-04 · Kill switch
> status: todo | priority: P1 | layer: core, ui | size: S | phase: 3 | depends: APR-01

- [ ] A switch on the board and a setting stop all publishing at once
- [ ] While it is on, no publisher runs and the board shows it clearly; nothing is scheduled on a platform, so nothing gets out while it is on (ADR-015)
- [ ] The switch is checked again before every retry: a retry waiting when it goes on is dropped and the target goes back to `approved`; a request already sent finishes and its answer is recorded (ADR-016). Test: the switch turned on between an attempt and its retry

#### Log
- 2026-11-23 [created]
