# The UI and the BFF: `apps/workspace`

**This is not the Next.js of your training data.** Read the guide in `node_modules/next/dist/docs/` before writing Next code.

- Check a permission through `bff/authz/decide.ts` or its gates, never a role name.
- Remove a permission by adding its slug to `RETIRED_PERMISSIONS` (`bff/authz/retired-permissions.ts`) as well: otherwise the deploy fails, not CI.
- A new capability for the agent is a variant of an existing operation (`mergeOperations`, `bff/agent-api/variants.ts`), not a new one.
- Coerce a raw `sql<T>` result at the repository (`new Date(row.x)`): the type is a claim, the driver returns a string.
- [`design-language.md`](../../docs/design/design-language.md) wins over any design skill, and `packages/brand/` wins over it for shape, elevation and status colour (ADR-0192).
- Run scripts without `--bun` (ADR-0103); serve `/dev/*` with `task local:previews`, never a bare `next dev`.
