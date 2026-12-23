# ADR-095: One expiry alert per post and reason, naming its platforms

- Status: accepted
- Date: 2026-12-21
- Cards: APR-17

## Context

Each expired target made its own alert, sent to each admin: when post 95's approval closed on 2026-12-21, each of
the two admins got 6 messages, one per platform and story, all saying the same thing.

## Decision

- The targets that `onExpired` gets in one call (one run of the minute's job, one late approval, one held claim) are
  grouped by post and reason (approval closed, missed, the day's limit, ended), in the order they came. Each group is
  one alert, sent to each admin as any alert is (kept and resent, APR-11).
- The alert names the post's platforms, grouped by time: "على تليجرام وفيسبوك (ميعاده 10:00) وستوري فيسبوك (ميعاده
  10:01)". Approvals that closed at different moments name each moment beside its time; the day's limit names each
  platform's `DAILY_LIMIT_*` setting.
- One target alone reads as it did before.
- Alerts of other kinds (failed, unknown, comments) are not grouped.

## Consequences

- A post whose approval closes on six targets is one message per admin, not six.
- The day's limit is found one target at a time, when it is claimed, so its alerts are still one per target unless
  they come in the same call.
