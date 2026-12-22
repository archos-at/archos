# The public website: `apps/website`

- Change a style in `packages/brand`, then `node packages/brand/sync.mjs`; `src/styles/brand/` is a copy.
- Build from `src/components/` and tokens only; a new visual is a design-system change first.
- A change to what PostHog receives changes `src/i18n/pages/privacy.ts` in the same commit.
- Text on a photo needs its selector in `PHOTO_TEXT` (`scripts/check-accessibility.mjs`), or nothing measures its contrast.
- After changing a page, run `bun run build && bun run check:a11y`.
