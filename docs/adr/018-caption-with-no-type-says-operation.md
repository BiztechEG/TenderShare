# ADR-018: A caption with no tender type says "عملية"

- Status: superseded by ADR-049
- Date: 2026-11-26
- Cards: CNT-02

## Context

The approved caption template (publishing specification, section 5) opens with "{الجهة} طارحة {نوع العملية} لـ{الموضوع}." and its rule drops a missing value from its line. When the API's `type` is `null`, dropping it leaves "طارحة لـ…", which does not read. Review finding RV10-02 (batch 10) pointed out that writing a word the template does not have is an exception to that rule. The supervisor decided on 2026-11-26 to keep the word.

## Decision

- When `type` is `null` (or empty, or "غير محدد"), the opening sentence says "عملية" in its place: "{الجهة} طارحة عملية لـ{الموضوع}."
- The first line ("⚡ {type} | {sector}") still drops the missing type, as the template's rule says.

## Consequences

- The opening sentence always reads, whatever the API sends.
- "عملية" is the only word in the caption that does not come from the API or the template's fixed lines. It holds no number or date, so the rule that numbers and dates come only from the API (ADR-003) still holds.
