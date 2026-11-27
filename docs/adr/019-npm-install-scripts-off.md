# ADR-019: npm install scripts are off

- Status: accepted
- Date: 2026-11-26
- Cards: ENV-05, ENV-02

## Context

ENV-05 added `better-sqlite3` 13 (ADR-009). The package ships ready binaries for every platform in its `prebuilds/` folder and loads them itself, but it also carries a `binding.gyp`, so `npm ci` adds the default install step `node-gyp rebuild`. That step needs Visual Studio's C++ tools, which neither the CI runner nor the admin's machine has, and the `checks` job failed at `npm ci`. A fresh `npm install` on a machine with the lockfile did not run the step, which is why the work passed locally. Proposed by Claude on 2026-11-26 to fix the CI; the supervisor accepted it on 2026-11-27.

## Decision

- `.npmrc` in the repository sets `ignore-scripts=true`: no package runs an install script, on the CI or on the admin's machine.
- A package added later that needs its install script is a new decision.

## Consequences

- `npm ci` and `npm install` work without a compiler; `better-sqlite3` uses its bundled binary.
- No dependency can run code at install time, which also closes that way in for a bad package.
- `npm run` scripts of this project still run; only install scripts of packages are off. The only other package with one, `fsevents`, is for macOS only.
