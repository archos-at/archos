# The UI and the BFF: `apps/workspace`

The product UI, the BFF routes under `app/api`, and tenancy, authorization and the database.

**This is not the Next.js of your training data.** Next 16 changed APIs, conventions
and file layout: read the guide in `node_modules/next/dist/docs/` before writing Next
code, and heed its deprecation notices.

Each rule in full, with its reason: [`workspace-rules.md`](../../docs/architecture/workspace-rules.md).
For how the UI looks, [`design-language.md`](../../docs/design/design-language.md) wins over any design skill; for shape, elevation and status colour the design system in `packages/brand/` wins over it (ADR-0192).

- Declare `authz` on every `app/api` route's factory (`@/lib/api/handler`). `authz-coverage.spec.ts`. Check a permission, never a role name, through `bff/authz/decide.ts` or its gates. Review.
- Remove a permission by adding its slug to `RETIRED_PERMISSIONS` (`bff/authz/retired-permissions.ts`)
  as well. Nothing in CI: the deploy's `grid-app-authz-catalog` Job fails with `UNKNOWN <slug>`.
- A new table gets `SELECT secure_table(...)` in its migration. `rls-coverage.spec.ts`.
- Put the organization in every `getCached` / `setCached` key; a shared key goes in
  `eslint-rules/global-cache-keys.mjs` with its reason. `grid/require-tenant-cache-key`.
- A query on `documents`, or on one document's facts, ANDs `documentVisibleTo(reader)` into
  its own WHERE. `documents/document-visibility.spec.ts`.
- Only `bff/agent-api/dispatch.ts` calls `runAsActingSession`. `acting-session.spec.ts`.
- The agent reaches the workspace through `/api/mcp` operations; an internal route it calls is registered in `app/api/internal/internal-routes.json`. `internal-routes.spec.ts`, `test_one_door.py`. A new capability is a variant of an existing operation (`mergeOperations`, `bff/agent-api/variants.ts`), under `AGENT_OPERATION_CEILING`, named from `AGENT_NOUNS`. `agent-catalog-ceiling.spec.ts`.
- An agent operation takes explicit, validated arguments and reads defaults from the signed turn or project, never from query text; a state or Land argument resolves against the released record and an unknown or ambiguous one is refused with the candidates. Normal retrieval over the raw query is fine; parsing or guessing structured arguments from it is not ([the rule](../../docs/architecture/adding-a-tool.md#a-tool-does-not-read-intent)).
- Reach the Python backend through `getBackendUrl` and `internalServiceHeaders`. `internal-auth.spec.ts`, `backend-url.spec.ts`.
- `sql<T>` is a type only: decode a time with `max(column)` or `.mapWith(column)`. `grid/no-restricted-syntax`, `grid/sql-parameters`.
- Translate through the namespace's module (`@/i18n/namespaces/<ns>`), never the whole dictionary. `aggregate-imports.spec.ts`.
- Work over many items is a BFF job on Hatchet, never a browser loop. `browser-work-loops.spec.ts`.
- Run scripts without `--bun` (ADR-0103); serve `/dev/*` with `task local:previews`, never a bare `next dev`.

Before you add a card type, a status column, a lint rule, a canvas or chat capability, or a
spec that reads the tree from disk, read its row in
[`workspace-rules.md`](../../docs/architecture/workspace-rules.md#obligations): each has a
registry its spec holds you to.
