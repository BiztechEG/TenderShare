---
title: Phases
---

The phases of [docs/plan.md](../../plan.md), with the same numbers, in execution order. Every card belongs to one phase
(`phase: 2`); the order inside a phase comes from dependencies, then priority. A phase **gate** is a card every card of
that phase waits for, and it opens the phase only when it is `done`.

## 0 · Setup
> goal: Repository, board and development environment ready.

## 1 · Architecture
> goal: Main design choices recorded as ADRs and architecture notes; the supervisor approves them.

## 2 · Site API
> goal: `GET /api/social/tenders` and `GET /api/social/archive` live in the old system, the same in the new one, and the contract check passing.

## 3 · Prepare and approve
> goal: Every morning the day's posts (caption and design), and the archive post once the day's archive appears, are on the board and on Telegram for approval; nothing is published yet.

## 4 · Publish
> goal: Approved posts go out on time to Telegram, Facebook, Instagram, the LinkedIn page and the WhatsApp channel; failures alert, nothing is posted twice; click tracking in both sites.

## 5 · Release
> goal: A tagged release started at logon on the admin's machine (ADR-009); CHANGELOG and docs up to date.

## 6 · Later
> goal: Stories, weekly report and educational posts.
