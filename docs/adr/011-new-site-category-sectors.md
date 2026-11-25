# ADR-011: One copier category under computers on the new site; two known sector differences

- Status: accepted
- Date: 2026-11-24
- Cards: SRC-07, SRC-03

## Context

The SRC-02 and SRC-06 comparisons found that the two systems give some old tenders different sectors. Both causes are in the new site's legacy import:

- The old site has the category name "توريد وصيانة ماكينات تصوير" twice: 694 under "اجهزة حاساب و برمجيات" (4,949 active tenders, 67 open on 2026-10-31) and 695 under "كتب و ادوات مكتبية" (301, one open). The new site requires unique category names, and its seed puts the one category under office supplies, so the import moved all 694 tenders to that sector.
- 93 old tenders have no category (`cat_id` 0 or 14; dated 2019 to 2026-10-01, none open). The new site requires a category for every tender and a sector for every category, so the import gives them the fallback category "غير مصنف", which sits under "اجهزة حاساب و برمجيات". The old site counts them under no sector.

Options were a second category with another name (the `category` field would then differ on 4,949 tenders), a hidden "uncategorized" sector treated as none by both endpoints (a change in both sites for tenders no post will ever show), or accepting the differences.

## Decision

- The new site keeps one category of that name, under "اجهزة حاساب و برمجيات", where most of its tenders were. The import sets it (`legacy.category_sector_from` lists old category 694).
- Two differences are accepted and are not fixed: the 301 tenders of old category 695 show "اجهزة حاساب و برمجيات" on the new site instead of "كتب و ادوات مكتبية", and the 93 tenders with no category show `category` "غير مصنف" and its sector on the new site instead of `null`.
- The SRC-03 contract check allows exactly these, recognised from the answers themselves: `category` "توريد وصيانة ماكينات تصوير" with `sector` "كتب و ادوات مكتبية" on the old site and "اجهزة حاساب و برمجيات" on the new; old `category` `null` with new "غير مصنف"; and archive sector counts that differ only by those tenders.

## Consequences

- Across all 2,852 archive days, the sector difference drops from 4,947 + 93 tenders to 301 + 93; the last affected day is 2026-10-16.
- One open tender (old category 695) can still show a different sector in a post until its deadline.
- SRC-03 carries these two allowances; any other sector difference still fails it.
