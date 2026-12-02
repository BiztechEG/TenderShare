# ADR-049: A free tender's opening sentence is "<type> من <entity> ل<title>"

- Status: accepted
- Date: 2026-12-02
- Cards: CNT-13

## Context

The approved template opened a free tender's caption with "{الجهة} طارحة {نوع العملية} لـ{الموضوع}." and ADR-018 put "عملية" in place of a missing type. The review of the first day's posts (S12) found two faults in it: "طارحة" is feminine, wrong for a masculine entity ("مكتب الخبير المثمن أحمد عزت علي طارحة مزايدة…"), and a title that starts with "عملية" gives "لـعملية بيع…", the word doubled when the type is missing. The supervisor chose on 2026-12-01 the form "<type> من <entity> لـ<title>", with no "طارح/طارحة" (CNT-13). This decision supersedes ADR-018, whose rule for a missing type it keeps in the new form.

## Decision

- The opening sentence is "{type} من {entity} ل{title}." with the ل joined to the title, for example "مزايدة من مكتب الخبير المثمن أحمد عزت علي لبيع خطوط إنتاج …".
- With no type (null, empty or "غير محدد") the sentence says "عملية" in its place (as ADR-018): "عملية من {entity} ل{title}.". The first line still drops the missing type.
- A title that starts with the word "عملية" (or "عمليه") loses that word; a word that only starts with those letters ("عمليات") is kept.
- A title that starts with "ال" takes "لل" ("للتوريد", not "لالتوريد"), also once "عملية" is dropped.
- A title that does not start with an Arabic letter (a digit, a Latin name) keeps "لـ", so the ل stays a separate letter ("لـ25 جهاز").
- The entity is still the real name or "جهة كبيرة" (ADR-005). The paid teaser's opening is unchanged.

## Consequences

- The sentence reads for any entity, masculine or feminine, and never doubles "عملية".
- It is never longer than the old one, so the caption limits (FIX-01) hold as before; a caption over them is still refused.
- "عملية" stays the only word not from the API or the template's fixed lines; it holds no number or date (ADR-003).
- A title starting with "ال" that is not the article (rare) gets "لل" all the same.
