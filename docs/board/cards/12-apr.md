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
- [ ] A post not approved 30 minutes before its time is not published, and the admin is alerted
- [ ] A test covers both rules

#### Log
- 2026-11-23 [created]

## APR-04 · Kill switch
> status: todo | priority: P1 | layer: core, ui | size: S | phase: 3 | depends: APR-01

- [ ] A switch on the board and a setting stop all publishing at once
- [ ] While it is on, no publisher runs and the board shows it clearly

#### Log
- 2026-11-23 [created]
