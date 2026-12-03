---
status: accepted
date: 2026-12-03
decision-makers: product owner (Matthias), Grid engineering
consulted: Grid engineering
informed: everyone working in this repo
---

# tsrs type checks the JavaScript projects, and oxlint's type-aware rules run on it

## Context and Problem Statement

ADR-0103 made `bun check` (Bun 1.4.5's bundled TypeScript 7 checker) the type
check of `apps/workspace`, `apps/cms`, `deploy/pulumi` and its policy pack. Lint
was oxlint without type information, so a promise nobody awaited, or an async
handler passed where a void callback was expected, went unflagged.

tsrs (`oxc-project/tsrs`) is a Rust port of the TypeScript 7.1 checker with the
same CLI. oxlint 1.92 and later finds it when it is installed and runs its
type-aware rules on it. Turning those rules on in `apps/workspace` found 214
findings, 113 after allowing `act` to float. Among them were a spec whose failing
assertion hung for 50 s instead of failing, and the `server.js` request and upgrade
handlers, whose rejections nobody caught.

## Decision Drivers

* One checker engine for both the type check and type-aware lint, so the two
  cannot disagree about a type.
* The type check stays the gate on everything the tsconfig holds, including
  Next's generated route types.
* Less wall time and memory per check, on CI's no-cache path and in the
  pre-commit hook.

## Considered Options

* Keep `bun check`, and lint without type information.
* tsrs for the type check, and oxlint `--type-aware` on tsrs.
* oxlint `--type-aware --type-check` as the only run, with no separate type check.

## Decision Outcome

Chosen option: "tsrs for the type check, and oxlint `--type-aware` on tsrs".
The single-run option misses the errors of Next's route validator: oxlint lints
no gitignored path, `.next/` among them, and `--type-check` reports only the files
it lints. A page exporting a wrong `generateStaticParams` passed it, while `tsrs`
and `bun check` both refused it.

- Every package that type checks runs `tsrs --noEmit --fast`: `apps/workspace`
  (after `next typegen`), `apps/cms`, `deploy/pulumi` (both tsconfigs) and
  `deploy/pulumi/policy`. `tsrs` is a devDependency at one exact version in each.
- `apps/workspace` lints the whole package with `oxlint --type-aware`, and
  `TSRS_FAST=1` is set. `typescript/no-floating-promises` (with `act` from
  Testing Library allowed), `no-misused-promises` and `await-thenable` are errors.
- `tsconfig.json` includes `app/.well-known/**/*.ts`: TypeScript's `**` glob
  skips dot-folders, so those routes were never type-checked. The first lint
  run over the whole tree showed it.

Bun stays the installer, script runner and bundler (ADR-0103). `apps/website`
stays on `astro check`, the only checker that reads `.astro` files.

### Consequences

* Good, because the workspace's type check takes about 4 s with no cache, against
  about 4.7 s for `bun check` on the same tree, and type-aware lint adds about 8 s.
* Good, because the type check no longer moves with the Bun version: a Bun bump
  is no longer a TypeScript bump.
* Bad, because tsrs is a prerelease (`7.1.0-beta.tsrsN`) maintained outside
  Microsoft. A conformance gap would show as a type error tsrs reports or misses
  where TypeScript 7.1 does not.
* Bad, because `--fast` adapts the checker count to the machine. In rare cases
  TypeScript itself reports different diagnostics when the checker count or file
  order changes, and `--fast` inherits that sensitivity.
* Neutral, because SemVer sorts `tsrs10` before `tsrs9`. A caret range would pick
  the wrong release, so the version is pinned exactly.

### Confirmation

* `tests/test_tsrs_pin.py`: every `package.json` that depends on `tsrs` names the
  same exact version, and no script runs `bun check`.
* `task workspace:types`, `task workspace:lint`, `task cms:check` and `task infra:types`
  are CI steps.

## More Information

Revisit when TypeScript 7.1 ships stable with its own fast checker. If that checker
matches tsrs's speed and serves oxlint's type-aware rules, one Microsoft
dependency would replace two prerelease ones.
