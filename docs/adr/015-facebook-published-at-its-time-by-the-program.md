# ADR-015: Facebook posts are published at their time by the program, not scheduled inside Facebook

- Status: accepted
- Date: 2026-11-26
- Cards: ARC-01, PUB-02, APR-04

## Context

PUB-02 sent an approved post to Facebook at approval time as a scheduled photo (`published=false` with `scheduled_publish_time`), so Facebook would publish it even with the admin's PC off. Review batch 5 (RV5-02) found that this breaks the kill switch (APR-04) and un-approving: once Facebook holds the scheduled post, stopping the program does not stop it, and cancelling it needs a second call that can fail. Every other platform is published by the program's one-minute tick at the post's time (ADR-009).

## Decision

- Facebook is published like every other platform: at the post's time the tick publishes it to `/{page-id}/photos` as a published photo, only while the target is `approved` and the kill switch is off.
- Nothing is scheduled inside Facebook. The program holds no remote scheduled state on any platform.
- PUB-02's requirement and card change to match.

## Consequences

- The kill switch and un-approving stop a Facebook post up to its time, with no remote call that can fail.
- A Facebook post whose time passes while the PC is off is not published late; it follows PUB-07 like the other platforms.
- The unpublished photo used for Instagram (ADR-006) is a different thing and is unchanged.
