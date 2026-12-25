# website

The public website of the company, built with Astro as a static site. It replaced the previous
site (slice 5 of the corporate design plan): the `web`
image builds this directory (`ci/image_inputs.py`). The old site was deleted on 2026-10-29;
it is in git history.

## Run

```bash
bun install        # first, and after a pull that moves bun.lock
bun run dev        # http://localhost:4321
bun run build      # static output in dist/
bun run build && node runtime/server.mjs     # serve it as production does: headers, /healthz, 404
bun run check      # astro check, the brand copies (sync --check), then the brand rules (ci/checks/check_brand_rules.mjs)
bun run test       # runtime specs (node --test) and src/**/*.test.ts (bun test)
bun run check:a11y # after a build: axe-core WCAG 2.2 AA on every page, DE and EN (needs Playwright's Chromium)
bun run check:routes           # after a build: every old address answers its route fate (301 in one hop, or 410)
bun run check:structured-data  # after a build: every JSON-LD block parses and carries its type's required fields
```

Or from the repo root: `task website:install`, `task website:check`, `task website:build`, and
`task website:verify` for everything CI runs.

## Analytics

**The PostHog project must have cookieless server hash mode set to "stateful"**
(Settings, Project, Web analytics), or PostHog discards every cookieless event. On 2026-10-29 it was
off (`cookieless_server_hash_mode: 0`); the owner switches it.

## Forms

The deploy sets the env from `websiteSmtpUser`, `websiteSmtpPassword` and `attioApiKey`
(`deploy/pulumi/src/config/website-mail.ts`). The sending user must be allowed to send as the contact address (Gmail,
"Send mail as"), or Gmail rewrites the confirmation's sender to the user.

## Media

| File in `public/media/` | Reference file | Where it is used |
|---|---|---|
| `share-card.png` | none, drawn by `packages/brand/build-brand-assets.mjs` (the wordmark and tagline from identity, outlined in Switzer Semibold, on the warm white) | `og:image` of every page without its own (1200 × 630, social previews); pages with a drawing have a card in `src/lib/share-cards.ts` |
| `pilot-office-gerner-gerner-plus.svg` | `f3402543bd.svg` | Pilot office logo row (home, demo) |
| `pilot-office-zz-architecture.svg` | `3a9b73f14d.svg` | Pilot office logo row (home, demo) |
| `pilot-office-feld72.svg` | `1310a1a557.svg` | Pilot office logo row (home, demo) |
| `pilot-office-bewe-emp.svg` | `9e162c17b0.svg` | Pilot office logo row (home, demo) |
| `funding-aws-gray.png` | `e8ea93f801.png` | Footer, funding note (Austria Wirtschaftsservice) |
| `login-photo.webp` | `10_Login_Arbeitsraum.png` (Drive, Fotos-und-Grafiken), 1441 × 1800, the same file as `packages/brand/authkit/login-photo.webp` | Not on a page: the photo beside the hosted AuthKit sign-in, which loads it from here (`docs/deployment/workos-authkit-branding.md`). Keep the address |

## What no check catches

- An AI-generated image carries the `AITag` component.
- A bracketed placeholder (`[14 Tagen]`) on a legal page reaches the reader; mark an unverified value `TODO(owner):` and
  list it in the pull request.
- An old public address you move or remove needs its fate in `redirects.mjs`; nothing notices a forgotten one.
- A new page goes in `PAGE_SOURCES` in `sitemap.mjs`, and its FAQ items go to `BaseLayout` as `faq`.
- A photo's master is 3840 px at its long edge at most, sRGB, never shrunk by hand, exported from `src/lib/media.ts`.
- PostHog's autocapture records clicks and views. Add a custom `posthog.capture` only for what it cannot see.
