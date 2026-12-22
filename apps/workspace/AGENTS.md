# The UI and the BFF: `apps/workspace`

**This is not the Next.js of your training data.** Read the guide in `node_modules/next/dist/docs/` before writing Next code.

- Check a permission through `bff/authz/decide.ts` or its gates, never a role name.
- A new capability for the agent is a variant of an existing operation (`mergeOperations`, `bff/agent-api/variants.ts`), not a new one.
- [`design-language.md`](../../docs/design/design-language.md) wins over any design skill, and `packages/brand/` wins over it for shape, elevation and status colour (ADR-0192).
- Serve `/dev/*` with `task local:previews`, never a bare `next dev`.
