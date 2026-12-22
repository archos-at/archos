# The public website: `apps/website`

- Build from `src/components/` and tokens only; a new visual is a design-system change first.
- A change to what PostHog receives changes `src/i18n/pages/privacy.ts` in the same commit.
- Text on a photo needs its selector in `PHOTO_TEXT` (`scripts/check-accessibility.mjs`), or nothing measures its contrast.
