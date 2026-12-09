# The UI and the BFF: the rules in full

The full form of every rule in [`apps/workspace/AGENTS.md`](../../apps/workspace/AGENTS.md),
with its reason and its check. The guide holds the one-line form; change both together.
Paths are relative to `apps/workspace`.

## Layout

`app/` is the Next routes, `ui/` the client code (`features/`, `components/`, `hooks/`,
`styles/`, `adapters/`), `bff/` the server side (domain modules, the database schema,
authorization, queues), and `i18n/`, `shared/`, `types/` and `utils/` are read by both.
Specs sit beside the code; `tests/` holds the harness (`test-utils/`, `mocks/`, fixtures)
and the specs that read the whole tree. The `@/lib/*` alias points at `bff/` and the other
`@/<dir>/*` aliases at the directory of that name (`tsconfig.json`). `migrations/` is the
Drizzle output. The workers, scheduler, purger and observability entrypoints stay at the
root: they are other process types of the same image.

## What the gate does not cover

`next build` does not typecheck (`typescript.ignoreBuildErrors`); run
`task workspace:types` (`next typegen`, then tsrs, TypeScript 7.1's checker in Rust,
ADR-0209). Bun is the toolchain here (install, scripts, bundling the deploy scripts)
and Node the runtime (ADR-0103): run scripts without `--bun`, which exports
`NODE_OPTIONS=--bun` and kills Turbopack's PostCSS step.

## Obligations

| When you | You must | What fails you |
|---|---|---|
| Add an `app/api` route | Declare `authz` on the factory from `@/lib/api/handler` | `apiRoute` does not compile; `authz-coverage.spec.ts` |
| Add a permission | `bff/authz/catalog.ts`. The deploy applies it to its environment (Job `grid-app-authz-catalog`); a new **resource type** is a dashboard step per environment, before the deploy | WorkOS drifts from the code. A project-tier permission that exists only in the catalog is held by nobody |
| Remove a permission | Delete it from `bff/authz/catalog.ts` and add its slug to `RETIRED_PERMISSIONS` in `bff/authz/retired-permissions.ts` in the same change. The deploy then takes it off every role and deletes it. [Retiring a permission](../deployment/workos-provisioning.md#retiring-a-permission) | Nothing in CI: the catalog Job `grid-app-authz-catalog` fails on the next deploy of every environment that still has it (exit 1, `UNKNOWN <slug>`) |
| Decide access | Check a permission through `bff/authz/decide.ts`, the single decision point. Adoption is incremental, so gates still call `hasPermission` / `requireProjectAccess` / `requirePlatformPermission` (ADR-0038 §6) | A role-name check breaks every custom role |
| Create a table | `SELECT secure_table('<table>','<predicate>');` in the same migration | `rls-coverage.spec.ts`, by name |
| Read tenant rows | Context from `getUserSession()`, or state it (`withTenant`, `withPlatformAccess`, `withOptionalTenant`) | `internalApiRoute` does not compile |
| Do work whose failure must not fail the request (a notification, a score, an optional load) | `bestEffort` (awaited, `null` on failure) or `bestEffortInBackground` from `@/lib/best-effort`, never a private catch-all. Both swallow an ordinary failure and never a `MissingTenantContextError`: work that ran outside a tenant slot is a bug, so the awaited one rethrows it and the background one reports it to error tracking | `bff/best-effort.spec.ts`; `bff/best-effort-copies.spec.ts` fails a private `bestEffort`-named wrapper |
| Give a route its operation (the root obligation) | Share the route's zod schema with the operation from a `bff/<area>/<x>-wire.ts` module, never a copy. [`headless-first.md`](../contributing/headless-first.md) | Review. A copied schema lets the operation and the route drift |
| Add or change a capability on the review canvas or in the chat (a mark action, a pointer, a look, a compare, a box to ask about) | Give it an entry in `bff/surface-parity/parity.config.ts`: its canvas form and its chat form, each a rendering, an `exempt` reason or a `gap` naming the slice that closes it. Regenerate `tests/fixtures/surface-parity.json` with `task generate`. [`agent-surface.md`](../architecture/agent-surface.md#surface-parity-canvas-and-chat) | `surface-parity/parity.config.spec.ts`; `packages/agent/tests/tools/test_surface_parity.py` for a canvas-group tool or `look` |
| Write anything an agent reads: an operation's name, summary or description, a schema's `.describe()`, a refusal or result text under `bff/agent-api/` | English, one word per concept, the glossary's word ([Agent surface and standard terms](../glossary.md#agent-surface-and-standard-terms)); German only for domain data, listed in the spec's `DOMAIN_DATA` with a reason. A route's own refusal reaches an agent in English through `getLocale()` | `bff/agent-api/english-only.spec.ts` |
| Write an endpoint | Route is a thin adapter, service owns logic and authorization, repository owns the SQL and bounds every list | Review. `publicApiRoute` needs an ADR |
| Write a route handler outside `apiRoute` / `internalApiRoute` / `publicApiRoute` | Read the request or `await connection()` before reading the environment. Cache Components (`cacheComponents` in `next.config.ts`) prerenders a `GET` that reads neither, and it serves build-time values. The factories already run per request | Review |
| Query the `documents` table, or a table carrying one document's facts (versions, roles, IFC models and elements, Prüfbuch confirmations, assignments) | Take a `DocumentReader` and AND `documentVisibleTo(reader)` (`bff/documents/visibility.ts`) into THAT query's WHERE; a session's item path loads the row with `findDocumentForSession`. A person's upload is held from everyone but its uploader and reviewers until its screening of the bytes it holds passes (ADR-0086). Make an `internalRead(why)` or the reviewer's reader only where the spec lists it; a person-facing path takes `shelfReaderFor` | `documents/document-visibility.spec.ts`, unless one of its allowlists says why |
| Read a raw `sql<T>` result | Coerce at the repository boundary (`new Date(row.x)`, `Number(row.x)`) | Nothing. `tsc` believes the annotation and you get `toISOString is not a function` at runtime |
| Reach for `any` | Use the real type, `Partial<T>`, `unknown`, or the fixtures in `@/test-utils/*` | `typescript/no-explicit-any` is an error in `.oxlintrc.json`, in tests too |
| Write a general-purpose helper | Search first, then put it in `bff/text/`, `bff/utils/` or `bff/format.ts` | A private copy is a fork, and the drift is invisible because each copy looks locally correct |
| Build a component | Compose atoms; if the kit lacks a shape, add the atom rather than a `<div className="…">` in the organism | Review. The viewport that ignored this had four floating panels in three materials, none testable |
| Show something a surface already shows | Compose the same atoms, or reuse the organism | Two lookalikes drift on the first token retune. `project-atoms.tsx` exists for exactly this |
| Add a card type | Classify it in `CARD_INTERACTIVITY` (`ui/features/cards/card-decision.ts`): `presentational`, `interactive` (its decision is kept on the message), or `live` (it shows server objects and every control writes to them, never to the message; give it a case in the `live card wiring` ratchet). An interactive or system (`SYSTEM_CARD_TYPES`) type is also added by hand to `SURFACE_EXCLUDED_LEAVES` in `ui/features/a2ui/catalog.tsx` (the Python copy in `cards/surface_card.py` is derived from `cards/catalog.py`'s sets): a leaf inside a surface has no message position for its decision to be keyed by | `task workspace:types`; `packages/agent/tests/cards/test_surface_excluded_parity.py` |
| Touch `ui/features/a2ui` | Keep the catalog the card types (ADR-0065). It is built from the generated `answerCardSchema`, so a card type is added in `packages/agent/src/agent/cards/models.py` and reaches the catalog through `npm run generate:cards`; only the frontend's `SURFACE_EXCLUDED_LEAVES` is kept by hand (row above) | `card-schemas` pre-commit hook; a type missing from the catalog is refused by `preflight` and drawn without A2UI |
| Store a card's answer | On `ChatMessage.cardInteractions` via `useCardDecision`, except for a card that shows a server proposal (`proposal_id`, ADR-0105): the proposal records who decided and when, and the card writes nothing to the message ([`proposed-changes.md`](../architecture/proposed-changes.md)) | A reload re-applies the patch; neither endpoint is idempotent |
| Import across a seam | Keep the direction `app` → `ui/features` → `ui/components` → `bff`: `bff/` imports no `ui/features/`, `ui/components/` or `app/` (the agent catalog's route loaders excepted), `ui/components/` imports no `ui/features/`, a feature reaches another only through its index and never in a cycle, and client code names a `server-only` module with `import type` alone. A shared piece moves down into `bff/`. When you remove a known violation, `bun run lint:seams:baseline`. [`module-seams.md`](../contributing/module-seams.md) | `bun run lint:seams` in `task workspace:lint` (dependency-cruiser): a new violation fails, and so does a baseline entry that is gone |
| Add a lint rule of our own | Write it against ESLint's rule API in `eslint-rules/`, register it in `eslint-rules/index.mjs`, switch it on in `.oxlintrc.json`, spec it with oxlint's `RuleTester`, and plant a violation in `eslint-rules/lint-config.spec.mjs`. Suppress with `oxlint-disable-next-line <rule> -- <reason>` | `lint-config.spec.mjs` fails when a guarded rule stops firing at the path it guards. [`lint-evaluation.md`](../contributing/lint-evaluation.md) |
| Add user-facing copy | Add the key to every dictionary in `i18n/dictionaries`. Translate through the namespace's module, `useTranslations(chatCopy)` with `chatCopy` from `@/i18n/namespaces/chat`, never the whole dictionary: that import puts every spec that translates anything below every copy change. A new namespace gets its module there too | `key-coverage.spec.ts`; `aggregate-imports.spec.ts` |
| Ship a user-visible surface | A `/dev/<name>` preview route under `app/dev/`, which is what the root obligation's capture shoots. Let Figma inspire it (never a template) and walk Nielsen's ten heuristics, stating in the PR what the surface does for each; every explanation in it first answers why the surface needs it ([design language](../design/design-language.md#principles), principles 7 to 9; shape, elevation and status colour follow the design system in `packages/brand/`, ADR-0192) | Review. [`docs/ux/visual-screenshots.md`](../ux/visual-screenshots.md) |
| Write a spec that reads the tree from disk (`readFileSync`, `readdirSync`, a walker) | Only a structural guard across the tree reads source files, and it parses them (`@/test-utils/source-ast`, `@/test-utils/sql-statements`) and is listed in `ci/ast_guard_specs.txt`; any other spec tests behaviour ([`code-conventions.md`](../contributing/code-conventions.md#specs-test-behaviour)). Declare what it reads in its first line, `// @disk-inputs: <globs relative to apps/workspace>`: `node scripts/declare-disk-inputs.mjs <spec>` writes it from a recorded run. Without it the spec runs on every pull request's UI selection; with a wrong one, a change to what it reads skips it ([`ci.md`](../contributing/ci.md)) | `config/test-runner/disk-inputs.ts` fails a spec that reads a path its line leaves out; the `spec-source-reads` hook fails a spec that reads source text without parsing it |
| Call the Python backend | Take its address from `getBackendUrl` (`@/lib/backend-url`, the leaf; `@/lib/backend-proxy` re-exports it but pulls AuthKit) and the service token from `internalServiceHeaders(baseUrl)` (`@/lib/internal-auth`). No token, or plain HTTP to a public host, throws `InternalServiceUnavailableError` (a 503) and sends nothing; catch it only where the backend route really answers without the token | `internal-auth.spec.ts` fails any other file that spells `x-grid-internal-token`; `backend-url.spec.ts` any other read of `process.env.BACKEND_URL` |
| Add a status column, or a record whose state changes over time | Declare its states and legal moves with `defineLifecycle` (`shared/lifecycle/define-lifecycle.ts`) beside its vocabulary, read the writer's `WHERE` list from it, and list it in `bff/lifecycles/registry.ts`; regenerate the reference with `task generate` (ADR-0179) | `bff/lifecycles/registry.spec.ts` fails a declaration that is not registered or not in the reference; review for a column that has none |
| Set `documents.status` from a new function, or call `setDocumentReconciledStatus` from a new file | A job's outcome goes through `reconcileDocumentStatuses`. Any other new writer is listed in `STATUS_WRITERS` with the guard in its `WHERE`, and why that guard is not the lifecycle's list if it is not | `bff/documents/status-writers.spec.ts` |
| Build work over many items, or longer than one request | A server run: a BFF job, which runs as a `bff-job` on Hatchet (ADR-0121, ADR-0150; its row in `bff_job_queue` stays the job's record: payload, attempts, holder). The browser starts it, reads it and asks for the next step; it never loops over items | `browser-work-loops.spec.ts`, a per-file ratchet; review |

## Rules that need more than a row

**The UI is built atomically: atoms → molecules → organisms → route.** Shape
is a primitive (`ui/components/ui/raised-card.tsx`) and the domain is an atom on
top of it (`ui/components/projects/project-atoms.tsx`); the viewport's kit is
`ui/features/bim/components/viewer/index.ts`. The layers:
[`docs/design/design-language.md`](../design/design-language.md#component-layers-atomic-design).

**Authorization checks a permission, never a role name.** Both bypasses are
permissions: `org:projects:administer` reaches every project in one
organization, and platform access is membership of the platform organization
(`bff/authz/platform.ts`) *plus* the specific `platform:*` permission the surface needs.
`session.role === 'admin'` looks equivalent and is not. It denies a custom role
holding every `org:*` permission, and grants any role that shares the name.

**Stepping up is not authorization.** Row-level security guards application
bugs, the missing `WHERE` and the widened join. Anything running arbitrary SQL as
`app_rw` can name any tenant, so every platform-scope caller keeps its own
check. RLS is the backstop, never the plan.

**Put the organization in every cache key.** `getCached` returns before the
loader runs, so a key without the organization serves whatever the first caller
populated and never enters the tenant scope. `bff/project-profile/prompt-view.ts`
is the pattern, and `grid/require-tenant-cache-key` is the check: a `getCached`
or `setCached` key with no organization segment fails lint. A key that really is
one per deployment (platform defaults, an upstream catalog) goes in
`eslint-rules/global-cache-keys.mjs` **with the reason it is safe to share** —
an unexplained entry there is indistinguishable from a leak somebody silenced.

**The project profile has one form, the intake wizard.** Settings shows it
read-only and links there. Its facts are interdependent, so edits belong in the
guided flow rather than a second form. The Projekterfassung (ADR-0111) is not a
second form: it confirms or dismisses what the agent read, and answers a single
open question with the wizard's own control (`intake-question-field.tsx`),
writing through `patchProjectProfile`, the profile's one door.

**Only `bff/agent-api/dispatch.ts` enters the acting session.** An agent has no
AuthKit cookie, so `getUserSession()` has a second answer: the session
`runAsActingSession` (`bff/agent-api/acting-session.ts`) binds to one MCP call,
built by `resolvePinnedRequesterSession`. Call `runAsActingSession` from
`dispatch.ts` alone, with that session and never one a request supplied: any
other caller is a way past every route's `authz`, and `acting-session.spec.ts`
fails it. [`agent-surface.md`](../architecture/agent-surface.md#the-acting-session).

**The product's name (the root obligation) comes from `bff/brand.ts` here.**
`PRODUCT_NAME` reads `apps/workspace/shared/brand/identity.json`, the synced copy of
`packages/brand/identity.json`; `withProductName`, beside it, fills a dictionary's
`{productName}`, and `i18n/product-name.spec.ts` fails a string that spells the name.

## Reference

- [`docs/architecture/bff-service-architecture.md`](../architecture/bff-service-architecture.md),
  ADR-0017 (repository/service), ADR-0038 (authorization), ADR-0041 (RLS).
- Conventions: [`docs/contributing/code-conventions.md`](../contributing/code-conventions.md).
