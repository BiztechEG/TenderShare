# ADR-024: Every third post is a paid teaser, each kind fills in for the other, and the teaser caption speaks of an opportunity

- Status: accepted
- Date: 2026-11-27
- Cards: CNT-07, CNT-10

## Context

ADR-007 makes some of each day's posts teasers of paid tenders, 1 out of every 3 per platform to start, as a setting. The day's posts are made by CNT-10: post i goes to each platform that has an i-th post a day, at that platform's i-th time (Telegram, Facebook and Instagram 3 a day at 10:00, 14:30 and 20:00; LinkedIn and WhatsApp 1 at 10:00). It was open which post is the teaser, what happens on a day with too few paid or free tenders, and what the teaser caption says. The supervisor chose on 2026-11-27.

## Decision

- The setting `PAID_EVERY` (default 3, 0 turns teasers off) makes every n-th post of the day a teaser: with 3, the third, sixth and so on. A platform with n posts a day gets n / 3 teasers rounded down, so with the defaults the 20:00 post on Telegram, Facebook and Instagram is a teaser and LinkedIn's and WhatsApp's one post stays free.
- When the day has no paid tender left for a teaser's place, that post takes a free tender; when it has no free tender left for a free place, that post takes a paid one. The day keeps its number of posts; on a day with few free tenders the teasers can be more than 1 in 3.
- Swap keeps a post's kind: a teaser is swapped for the next paid tender, a free post for the next free one.
- The teaser caption, on the approved template's lines:
  - `⚡ {type} | {sector}`
  - `🔥 فرصة جديدة: {title}.`
  - `📍 {city}`
  - `📅 متاحة لحد: {deadline}`
  - the sector's audience line, as in the free caption
  - `🔒 تفاصيل المناقصة كاملة للمشتركين، اشترك وشوفها 👇`
  - the link, the WhatsApp line, and the hashtags (left out on Telegram, as in the free caption)

## Consequences

- The first post of the day, the one every platform has, is always free.
- LinkedIn and WhatsApp get no teasers while they post once a day; more posts a day there would give them teasers too.
- Changing the teaser's place or wording later is a new ADR superseding this one.
