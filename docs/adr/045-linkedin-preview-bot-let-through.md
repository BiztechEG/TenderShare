# ADR-045: LinkedIn's preview bot is let through the sites' automated-client check

- Status: accepted
- Date: 2026-11-29
- Cards: FIX-02

## Context

LinkedIn's preview bot says `LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)`. The two sites check it differently:
- **The old site:** `BlockAutomatedClients` refuses every web page to a User-Agent that names a listed tool, and `Apache-HttpClient` is one of them. So the bot gets a 403 on `/s/{id}` and on the tender's page. A LinkedIn post's link has no preview, and the bot's visit is not recorded (ADR-037).
- **The new system's API:** it never refused `Apache-HttpClient`, because the mobile app's Java libraries send it.
- **The new system's website:** the same page check is planned as FE-07, with the old site's list. So the bot would be refused there too.

The other previews TenderShare's platforms use name no listed tool: `facebookexternalhit`, `meta-externalagent`, `TelegramBot` and `WhatsApp`.

The list catches only tools that name themselves. A scraper can send any browser's User-Agent, and the hourly and daily limits are the net for those. So letting a User-Agent that says it is LinkedIn's bot through opens no new way in.

On 2026-11-29 the supervisor chose to let through a User-Agent that starts with `LinkedInBot/` and contains `linkedin.com`.

## Decision

- **The rule:** `Apache-HttpClient` does not count when the User-Agent starts with `LinkedInBot/` and contains `linkedin.com`, in any letter case. It applies on every page, as for the other previews.
- **Other tools still count:** any other listed tool in the same User-Agent is still refused. So is `Apache-HttpClient` in any other User-Agent.
- **The old site:** `config/tender_guard.php` has the rule in `allowed_agents` (`names`, `starts`, `contains`), and `BlockAutomatedClients::allowed()` applies it.
- **The new system:** the API needs nothing. FE-41 in `docs/plans/port-from-laravel6-fe-changes-2.md` amends FE-07 with the same rule and its unit tests, to ship with FE-07. The FE-40 note now points to it.
- **Tests:**
  - The old site:
    - LinkedIn's User-Agent is served, in either letter case;
    - `Apache-HttpClient` alone is refused, and so is LinkedIn's name not at the start, without `linkedin.com`, or with another tool;
    - the Facebook, Meta, Telegram and WhatsApp previews are served;
    - LinkedIn's bot follows `/s/{id}?s=linkedin`, is recorded as a bot, and gets the tender's page as a person's browser does.
  - The new API: LinkedIn's User-Agent and the other previews are not refused.

## Consequences

- A LinkedIn post's tender link can have a preview, and its bot's visit is recorded with the bot mark on the old site now. On the new website, that comes once FE-07 and FE-41 ship.
- Anyone can send LinkedIn's User-Agent and be treated like any visitor: the tender limits still apply.
- A new preview bot that names a listed tool gets its own row in `allowed_agents`, and the same in FE-07.
