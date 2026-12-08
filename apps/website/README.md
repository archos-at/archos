# website

The public website of the company, built with Astro as a static site. It replaced the previous
site (slice 5 of [the corporate design plan](../../docs/design/corporate-design-plan.md)): the `web`
image builds this directory (`ci/image_inputs.py`). The old site was deleted on 2026-10-29;
it is in git history.

Every visual value comes from the shared design system in `packages/brand`. The brand strings come
from `src/lib/identity.ts`, which reads `identity.json`.

## Run

```bash
bun install        # first, and after a pull that moves bun.lock
bun run dev        # http://localhost:4321
bun run build      # static output in dist/
bun run build && node runtime/server.mjs     # serve it as production does: headers, /healthz, 404
bun run check      # astro check, the brand copies (sync --check), then the brand rules (scripts/check_brand_rules.mjs)
bun run test       # runtime specs (node --test) and src/**/*.test.ts (bun test)
bun run check:a11y # after a build: axe-core WCAG 2.2 AA on every page, DE and EN (needs Playwright's Chromium)
bun run check:routes           # after a build: every old address answers its route fate (301 in one hop, or 410)
bun run check:structured-data  # after a build: every JSON-LD block parses and carries its type's required fields
```

Canonical URLs, the sitemap, hreflang, feeds and JSON-LD use the address the site is served from,
not the brand's domain: `PUBLIC_SITE_URL` (CI passes the prod stack's `baseDomain`), else that key
read from `deploy/pulumi/Pulumi.prod.yaml`, else `identity.json` (`src/lib/site-url.mjs`;
[domain cutover](../../docs/deployment/domain-cutover.md)).

Or from the repo root: `task website:install`, `task website:check`, `task website:build`, and
`task website:verify` for everything CI runs.

## Production server

`runtime/server.mjs` wraps the Astro node adapter's handler:

- **Security headers** on every response (`runtime/security-headers.mjs`): a Content-Security-Policy
  with `script-src 'self'` (plus PostHog's two EU origins when analytics is on) and no inline script
  at all, which `vite.build.assetsInlineLimit: 0` in `astro.config.mjs` makes true; `frame-ancestors
  'none'`, HSTS (no `includeSubDomains`: that is the domain owner's call), `nosniff`, Referrer-Policy,
  COOP and a Permissions-Policy. JSON-LD is data and needs no allowance.
- **`/healthz`** answers `ok` from the process itself; the Dockerfile's healthcheck uses it.
  The Kubernetes readiness and liveness probes in `deploy/pulumi` (`src/app/web.ts`) use it too.
- **Cache-Control** for static files (`runtime/cache-control.mjs`).

Unknown addresses get `src/pages/404.astro`, rendered on request so `/en/...` answers in English,
with status 404 and `noindex`. A page rendered on request that throws (the 404 page itself, `/sign-in`,
`/web-analytics.js`) gets `src/pages/500.astro` the same way, with status 500: Astro renders it
for the failing address, so its "reload" asks for that address again, and logs the error, which the
page never shows. The 404, 410 and 500 pages share `StatusBlock` and `StatusDrawing` (the
drawing's motion: `packages/brand/css/status.css`). Old public addresses and their fates (301, or 410 Gone) are in
`redirects.mjs`; see [SEO](#seo). `runtime/gone.mjs` turns the 404 of a gone address into 410.

## Changelog

`/changelog/` and `/en/changelog/` render `src/data/changelog.json`: the weekly summaries from
`releasenotes/summaries.yaml` and nothing else (ADR-0156; every single note is in the app, behind
sign-in). `scripts/release_notes.py publish` writes it, at `task website:install` and before the `web` image
builds; it is not in git (`docs/contributing/release-notes.md`). Never edit the JSON; write a summary.
`src/lib/changelog.ts` reads it and builds the RSS feeds (`/changelog/rss.xml`, `/en/changelog/rss.xml`),
`src/views/ChangelogView.astro` lays each week out as a `ui-rows` row, its dates left and its summary
right, with a stable anchor per week (`#r-2026-W44`). Summaries from before the rename keep the name
they shipped under, and the page says so.

## Analytics

PostHog EU, through the official SDK and its built-ins. `/web-analytics.js` (`runtime/web-analytics.mjs`)
loads `posthog-js` when the container has `PUBLIC_POSTHOG_HOST` and `PUBLIC_POSTHOG_PROJECT_TOKEN`, and
answers an empty script otherwise.

**Consent, quietly** (owner decision D24). Until the visitor chooses, PostHog counts cookieless
(`cookieless_mode: 'on_reject'`, `opt_out_capturing_by_default: true`): nothing is stored on the device.
`src/components/ConsentNote.astro` shows a small note in the corner with two equal choices; "Accept"
calls `posthog.opt_in_capturing()` (the SDK then keeps `ph_<token>_posthog` as cookie and in
localStorage, and session replay may run with every input and text masked), "Decline" calls
`posthog.opt_out_capturing()` (stays cookieless). The SDK stores the choice in localStorage
(`__ph_opt_in_out_<token>`); the footer's "Cookie-Einstellungen" reopens the note. Without analytics
configured the note and the footer link never appear.

**The PostHog project must have cookieless server hash mode set to "stateful"**
(Settings, Project, Web analytics), or PostHog discards every cookieless event. On 2026-10-29 it was
off (`cookieless_server_hash_mode: 0`); the owner switches it.

What is measured, all by the SDK unless named:

| Signal | Source |
|---|---|
| Page views, page leaves with scroll depth (`$prev_pageview_max_scroll_percentage`), referrer, UTM parameters | `$pageview`, `$pageleave`, automatic |
| Web vitals (LCP, INP, CLS, FCP) | `capture_performance.web_vitals` |
| Clicks on links and buttons, form submits and changes, rage and dead clicks | autocapture |
| Where a call to action sits | `data-ph-capture-attribute-cta-area` and `-cta-label` on `Button`, `TextLink`, `CTABand` (areas: `header`, `mobile_menu`, `founders`, `security_cta`, `contact_info`, `not_found`, `server_error`; labels: `demo`, `login`, `open_app`, `contact`, `home`, `blog`, `retry`) |
| Language switch | `data-ph-capture-attribute-language-switch` (`de-en`, `en-de`) on the header link |
| Which form | `data-ph-capture-attribute-form` (`contact`, `demo`) on the form |
| `form_submitted` `{ form, method: 'site' \| 'mailto', fallback_reason?, locale, newsletter? }` | `MailForm.astro`, the one thing autocapture cannot see: whether the site sent the enquiry or handed it to the mail program, and why (`not_configured`, `budget_spent`, `send_failed`, `rate_limited`: the edge's 429, `network`, `http_<status>`). No field values |
| `website_enquiry` `{ outcome, form?, locale?, confirmed?, attio? }` | Server-side, `src/lib/enquiry-analytics.ts` from `/api/enquiry`: personless (`distinct_id` `website`), one per request. `outcome`: `sent`, `not_configured`, `budget_spent`, `send_failed`, `invalid`, `trap` (a bot); `attio`: `off`, `recorded`, `failed`. The browser cannot see whether Gmail took the mail; this can |
| `site`, `deployment` on every event | `site: 'website'` and the Pulumi stack (`POSTHOG_DEPLOYMENT`), registered at init and set on `website_enquiry`, so the website's events filter apart from the app's and dev's from prod's |
| `video_played` `{ video, locale }` | `Video.astro`, first play |
| Heatmaps | `enable_heatmaps` |

No event carries what a visitor typed. Dashboards: PostHog's Web Analytics product, filtered to
`archos.tech`, and the dashboard „Website (archos.tech)", whose SQL is in
[`deploy/posthog/website/analytics/`](../../deploy/posthog/website/analytics/) over the view
`website_events`. The conversion goals (the demo form, the contact form, a click to sign in) are in
[`deploy/posthog/project/settings.json`](../../deploy/posthog/project/settings.json).

## Forms

Contact and demo send through the site: `MailForm.astro` posts the fields as JSON to `/api/enquiry`
(`src/pages/api/enquiry.ts`). The endpoint mails the enquiry to the contact inbox, from the sending
Workspace user with Reply-To set to the visitor, then confirms to the visitor from the contact address.
The confirmation repeats nothing the visitor typed, because anyone can enter anyone's address. With
`ATTIO_API_KEY` set, the endpoint also upserts the person in Attio by email and attaches the enquiry as
a note (`src/lib/enquiry-delivery.ts`). Only the notification must succeed: a failed confirmation or
Attio call is logged and the visitor still sees "sent". Both mails go out as plain text and as HTML
in the design system's look, built with the shared `packages/mail` (copied to `src/lib/mail/`): table layout with inline styles, colours read
from `tokens.css` at build time, the light page with the dark footer, General Sans and Switzer where the
mail client loads web fonts, Helvetica elsewhere.

The site falls back to the earlier hand-off (owner decision D9) whenever it cannot send: no
`SMTP_USER`/`SMTP_PASSWORD`, a spent send budget (5 per client address and 60 per pod an hour), or a
failed notification. The form then builds a `mailto:` with a subject and a readable `Label: value` body
(`src/lib/mailto.ts`) and opens the visitor's mail program. Without JavaScript the browser's own
`mailto:` post does the same. A hidden `website` field traps bots: filled in, the endpoint answers as if
it had sent.

The deploy sets the env from `websiteSmtpUser`, `websiteSmtpPassword` and `attioApiKey`
(`deploy/pulumi/README.md`). The sending user must be allowed to send as the contact address (Gmail,
"Send mail as"), or Gmail rewrites the confirmation's sender to the user.

## Accessibility

`bun run check:a11y` (`scripts/check-accessibility.mjs`) serves `dist/` and runs axe-core with the
WCAG 2.0, 2.1 and 2.2 A/AA rules on every page in the sitemap plus the unlisted pages and the 404 page, at 1280 and 390 px,
with the mobile menu open and a form in its sent state. Text on a photo, which axe can only flag for
review, is measured against every pixel behind it. It fails on any finding, and `task website:verify`
runs it.

## Layout

| Path | What it is |
|---|---|
| `src/layouts/BaseLayout.astro` | `<head>`, skip link, header, `<main>`, footer. Every page uses it. |
| `src/components/` | One Astro component per design-system component, ported from `packages/brand/react`. |
| `src/lib/identity.ts` | Typed brand strings, read from `identity.json`; `withName` fills `{name}` in copy. |
| `src/i18n/` | Languages: the route table (`paths.ts`), the shell strings (`ui.ts`), navigation (`nav.ts`) and page copy (`pages/`). See [Languages](#languages). |
| `src/views/` | Page markup, one view per page, rendered for both locales. |
| `src/styles/brand/` | Committed copy of the design system (tokens, components, fonts, identity). Generated, never edited. |
| `src/styles/site.css` | Page glue only: skip link, `[hidden]`, image sizing. Uses tokens. |
| `src/assets/media/` | Photos, product screenshots and the video the pages render, as full-resolution masters (table below); `src/lib/media.ts` exports them. |
| `public/media/` | Files that keep a fixed address: the pilot office logos, the funding logo, the share card (table below). |

## Languages

German is the default and lives at the root; English is under `/en/` with English first segments (`/datensicherheit` is `/en/security`).
Astro's `i18n` config in `astro.config.mjs` sets the locales and `prefixDefaultLocale: false`. Everything else goes through two files:

- `src/i18n/paths.ts`: `ROUTES`, one row per page with its `de` and `en` path. `localePath(key, locale)` builds a link, `alternateOf(pathname)` gives the other locale's twin (language switch and hreflang), `localeFromUrl(url)` reads the locale of a URL.
- `src/i18n/ui.ts` and `src/i18n/pages/<key>.ts`: the strings. Each exports `{ de, en }` with `en` typed `typeof de`. Brand name as `{name}`, filled by `withName`.

A view takes a `locale` prop and renders the page once for both locales. The two route files only say which locale: `<HomeView locale="de" />` and `<HomeView locale="en" />`. `BaseLayout` requires `locale`, and so do the components that print a UI string (`Gallery`, `Video`, `AITag`, `DuoCards`, `SplitPage`).

A page in `UNLISTED_ROUTES` (`src/i18n/paths.ts`) is built but not offered: no link, no sitemap entry, `noindex`. Take its key out of that list to offer it again.

Every page renders through `src/layouts/BaseLayout.astro`, which provides the header, footer and
`<main>`. A page that needs no header (the split pages) passes `bare` to the same layout.
`src/i18n/nav.ts` builds the navigation and footer links for a locale; change the labels in `src/i18n/ui.ts`
and the paths in `src/i18n/paths.ts`, not in a page.

## Styles and brand

The files in `src/styles/brand/` are copies. `node packages/brand/sync.mjs` writes them from the
package, and `node packages/brand/sync.mjs --check` (run by `bun run check`) fails when a copy has
drifted. Change a token or a brand string in `packages/brand`, then sync.

## Media

Reference media from the eight-page reference site, renamed in English by what each file shows.
The tables give the source file and where it appears.

**Rendered media** are in `src/assets/media/`, as full-resolution masters: 3840 px on the long
edge at most, never shrunk by hand, WebP at quality 92 (photos) or 95 (screenshots), in sRGB.
Views take them from `src/lib/media.ts` and render them with Astro's `<Image>`, which builds
variants from 320 px (photos) or 640 px (screenshots) up to the master's width, with a `srcset` and
`sizes`, so a phone loads the variant its layout needs (the hero at 390 px: 57 KB instead of 181 KB).

A master must carry the device pixels of its widest drawing, or the browser enlarges it and it looks
soft. Measured on dev.archos.tech (2026-11-12, Playwright, drawn width × device pixel ratio against
the file the `srcset` chose): with 2560 px masters the hero was enlarged 1.08× on a 14-inch MacBook
(1512 × 2), 1.25× on a 16-inch (1728 × 2) and 1.9× on a 5K screen; a gallery card 1.29× on a phone
(390 × 3: 500 px high at 5:2 is about 3300 device pixels); `ai-search-compare-photo` (1104 px) 1.27×
on every retina screen; the founder portraits (560 and 380 px) up to 2.8× on a phone. Everything else
was drawn at or below its file's size. The hero, the gallery, the floor plan and the demo background
are now 3840 px masters from the Drive originals; `ai-search-compare-photo` and two of the founder portraits
still want larger originals. Images uploaded into a Claude chat
arrive at 2000 px on the long edge, smaller than these masters: replace a master only from the
original file (Drive, or committed to the branch), never from a chat upload.
The video is imported with `?url`, so it is served from `/_astro/` like the images. The built files
have hashed names, so a replaced master reaches every visitor at once. Photos show in their own
colours and brightness: no CSS filter darkens or tints them. Where text sits on a photo, the design
system's scrim behind the text gives it contrast (`components.css`, "Duo photo scrim"), and
`scripts/check-accessibility.mjs` measures it. The masters marked "Drive" come from the team's
Google Drive image folder `Fotos-und-Grafiken` (the video: its video folder), named by the page and
section order there.

| File in `src/assets/media/` | Source | Where it is used |
|---|---|---|
| `product-plan-revision-changes.webp` | Drive `01_Startseite_Hero.png` (5248 × 2992, from the owner's zip 2026-11-12), the composer hint retouched from the old name to the current one (Inter Regular 32.1 px, fitted to the original line by least squares); 3840 × 2189 | Home and „Planstände vergleichen“, hero image (plan revision with sources) |
| `product-search-derivation.webp` | Drive `02_Startseite_Galerie-1_Eine-Frage.png` (4960 × 1984), 3840 × 1536 | Home, gallery slide 1, "Suchen" |
| `product-compare-clearance.webp` | Drive `03_Startseite_Galerie-2_Planstand-und-Anforderungen.png` (4960 × 1984), 3840 × 1536 | Home, gallery slide 2, "Vergleichen"; „Planstände vergleichen“, requirements |
| `product-model-check.webp` | Drive `04_Startseite_Galerie-3_Komplexe-Modelle.png` (4960 × 1984), 3840 × 1536 | Home, gallery slide 3, "Prüfen" (3D model check) |
| `product-floor-plan-query.webp` | Drive `07_Startseite_Gebaut-fuer-Planungsbueros.png` (4864 × 1620), 3840 × 1279 | Home, "Gebaut für Architektur- & Planungsbüros." (floor plan with questions); „Baurecht durchsuchen“ and „KI für Architekturbüros“ (the escape-route question) |
| `planner-design-photo.webp` | Drive `05_Startseite_Planerinnen-entwerfen.png` (2576 × 1940), 2560 × 1928 | Home, duo card "Planer:innen entwerfen." (photo, white text on the scrim) |
| `ai-search-compare-photo.webp` | Drive `06_Startseite_KI-sucht-vergleicht-prueft.png`, 1104 × 1424 (the original's size; the Drive file is no larger, so it stays enlarged about 1.3× on a retina screen until a larger export exists) | Home, duo card "KI sucht, vergleicht und prüft." (dark card, photo) |
| `knowledge-video.mp4` | Drive `archos_wissen_final_C_2432.mp4` (video folder), unchanged (H.264, 2432 × 1216, 34 s; a provisional cut) | German home only (its frames carry German text; the English home has no visual there until an English cut exists), the video "Das Wissen Ihres Büros wird nutzbar." H.264 MP4 plays in every current browser, so there is no WebM twin |
| `knowledge-video-poster.webp` | The video's frame at 6 s ("Doch es liegt verstreut."), 2432 × 1216 | Same video, poster |
| `feld72-team-photo.webp` | The feld72 team photo the owner sent in the chat (JPEG, 2000 × 1294, sRGB), as WebP quality 92; © Vilma Pflaum Photography, credited under the photo. 2000 px is enough here: the widest drawing is about 1400 device pixels | Home, beside the feld72 quote, wide (`Quote` with `wide`, in its own proportions, never cropped) |
| `jonathan-uhlemann.webp` | Drive `Founder/Unknown.jpg` (702 × 700), cropped to 4:5, 560 × 700 | Home, founders row "Das Planungsbüro der Zukunft entsteht heute." (portrait, 4:5) |
| `matthias-bigl.webp` | AI-generated studio headshot from the owner's own selfies (GPT Image 2.6 Sunburst, 2026-12-08), framed to the other two portraits' eye and chin lines and set in greyscale, 1232 × 1536. Carries no `AITag`: the owner's decision, an exception to `packages/brand/docs/components/AITag.md` | Home, founders row (portrait, 4:5) |
| `ferdinand-rubenbauer.webp` | the retired site's team graphic (git history, `team.png`, right card, duotone), cropped to 4:5 and set in greyscale, 380 × 475; the largest version that exists, a new photo is still welcome | Home, founders row (portrait, 4:5) |
| `demo-panel-background.webp` | Drive `11_Demo_Hintergrund.png` (5248 × 2992, from the owner's zip), 3840 × 2189 | Demo, background of the form panel |
| `example-module-plan-rev-c.svg`, `example-module-plan-rev-d.svg` | Drawn for the blocks page with the blog covers' pens (`packages/brand/docs/blog-covers.md`): one residential module in plan, 1600 × 1000, as two plan states. Rev. D adds a desk to the kitchen counter, a built-in cabinet and an installation wall. Vector, so no `<Image>` variants; imported with `?url` | „Bausteine für Blogbeiträge“ (`/blog-bausteine/`, unlisted): the before/after comparison and the annotated image |

| File in `public/media/` | Reference file | Where it is used |
|---|---|---|
| `share-card.png` | none, drawn by `packages/brand/build-brand-assets.mjs` (the wordmark and tagline from identity, outlined in Switzer Semibold, on the warm white) | Every page, `og:image` and `twitter:card` (1200 × 630, social previews) |
| `pilot-office-gerner-gerner-plus.svg` | `f3402543bd.svg` | Pilot office logo row (home, demo) |
| `pilot-office-zz-architecture.svg` | `3a9b73f14d.svg` | Pilot office logo row (home, demo) |
| `pilot-office-feld72.svg` | `1310a1a557.svg` | Pilot office logo row (home, demo) |
| `pilot-office-bewe-emp.svg` | `9e162c17b0.svg` | Pilot office logo row (home, demo) |
| `funding-aws-gray.png` | `e8ea93f801.png` | Footer, funding note (Austria Wirtschaftsservice) |
| `login-photo.webp` | `10_Login_Arbeitsraum.png` (Drive, Fotos-und-Grafiken), 1441 × 1800, the same file as `packages/brand/authkit/login-photo.webp` | Not on a page: the photo beside the hosted AuthKit sign-in, which loads it from here (`docs/deployment/workos-authkit-branding.md`). Keep the address |

The reference fonts (`.woff2`) are not here: the design system ships them in `src/styles/brand/fonts/`.

## Icons

The icon is typographic: the wordmark's first letter in Switzer Semibold, ink on the warm white
(`packages/brand/docs/brand-basis.md`, "App icon"). `public/favicon.svg` is a copy of
`packages/brand/mark.svg`, its title filled from identity; it inverts under a dark colour scheme.
`favicon.ico`, `apple-touch-icon.png`, `icons/icon-{192,512}.png`, `icons/icon-maskable-512.png` (the
inverted variant) and `media/share-card.png` are drawn and rendered by
`packages/brand/build-brand-assets.mjs`, which writes them here and into the app (sharp and fontkit
from this app's devDependencies); a rename or a new tagline is a re-run of it. `bun run check` runs
its `--check`. `src/pages/manifest.webmanifest.ts` names them, with the name from
identity and the colour from the tokens. Every page carries schema.org `Organization` and `WebSite`
JSON-LD (`src/lib/structured-data.ts`), all from identity.

## Not done here

- The changelog page comes with the cutover work.
- There is no login page. Login goes to `/sign-in`, which hands over to the app; `/login` and `/en/login` redirect there.
- The company's LinkedIn URL is not known yet (`src/lib/social.ts`, TODO(owner)); the footer, contact page, privacy row and JSON-LD show it once it is set.

## SEO

The plan, its search clusters and what is still open: [`docs/product/website-conversion-and-seo.md`](../../docs/product/website-conversion-and-seo.md).

**Route fates.** Every address of the old site has one fate in `redirects.mjs` (owner decision D7):
a 301 to the page that answers the same question today, in one hop to its final target, or 410
when nothing here does. The table is written as data: `PAGES` (old top-level pages), `SECTIONS`
(old sections and the fate of each detail slug), `RENAMED_POSTS`, `RETIRED_BLOG_CATEGORIES` and `GONE_PREFIXES`; the `/de/*`
and `/en/<German segment>/*` aliases of the old site are derived from them. Astro answers the 301s
(`redirects` in `astro.config.mjs`). `src/pages/404.astro` asks `fateOf()` for anything no page
claimed: an alias the table does not spell out still gets its 301, and a gone address gets the
not-found view in its own words ("Diese Seite gibt es nicht mehr."), whose 404 `runtime/gone.mjs`
turns into 410 (Astro can send neither 410 from `redirects` nor a status of its own from the
error route). To change a fate, edit the row; `src/lib/route-fates.test.ts` fails a target that is
not a page, a chain, or a live page redirected away, and `bun run check:routes` asks the built
server for every row. A target other work adds (the changelog) is listed in `PENDING_TARGETS`
until it exists. Old spellings are history, so the brand-name checks skip `redirects.mjs`; tests
and scripts check those rows through the table and never spell them.

**Adding a page to the sitemap and the structured data.** A page in `ROUTES` (`src/i18n/paths.ts`)
is in the sitemap with its other-locale twin as the `xhtml:link` pair (`sitemap.mjs`). For its
`lastmod`, add its view and copy file to `PAGE_SOURCES` in `sitemap.mjs` (the date of their last
commit; the image build has no git, so there the page carries no date). Posts pair through
`translationSlug` and are dated by `pubDate`. A route in `UNLISTED_ROUTES` (same file) is built and
answers, but is left out of the sitemap, the navigation and `llms.txt` and carries `noindex`
(`BaseLayout`); `src/lib/unlisted-routes.test.ts` fails a link to it, and `check:a11y` still visits
it. JSON-LD comes from `BaseLayout`: every page has
`Organization` and `WebSite`; every indexed inner page gets a `BreadcrumbList` (Start › title;
pass `crumbs` for the levels between); a page that renders `FAQ` passes the same items as `faq`
and gets an `FAQPage`; anything else goes in `graph` (`SoftwareApplication` on home, `BlogPosting`
on a post, built in `src/lib/structured-data.ts`). No `offers` or ratings: there is no public price
and there are no public reviews. `bun run check:structured-data` holds all of it.

**Feeds and llms.txt.** `/rss.xml` and `/en/rss.xml` (`src/lib/feed.ts`, `@astrojs/rss`) keep the
old feed addresses; blog pages link them in `<head>`. `/llms.txt` is generated from identity, the
listed product pages' own titles and descriptions and the newest posts (`src/pages/llms.txt.ts`, copy in
`src/i18n/pages/llms.ts`).

**Social previews.** A blog post shares its cover (`/media/covers/<id>.png`, see [Blog](#blog)):
a cover is that page's motif and has no text, so it needs no font. Every other page shares
`share-card.png` (the wordmark and the tagline, drawn by `packages/brand/build-brand-assets.mjs`),
with its own title and description. Generated cards for the other pages (`astro-og-canvas`, or
satori) were not adopted: each card needs a design pass (the plan asks for a motif per page) and
the brand fonts in a format the renderer reads (the design system ships WOFF2 only), which no
integration does simply. The plan's card spec stays in the SEO doc as an open item.

## Signed in

A visitor who is signed in to the app sees "App öffnen" / "Open app" in the header instead of "Login".
The app keeps a contentless `signed_in=1` cookie on the website's domain while it has a session
([authentication flow](../../docs/technical-reference/authentication-flow.md#the-websites-signed_in-cookie)).
`src/scripts/signed-in.js`, loaded blocking in `<head>` from `BaseLayout`, sets `data-signed-in` on
`<html>` when it finds it, and `site.css` shows the matching one of the two buttons `Header.astro`
renders (`.site-signed-out`, `.site-signed-in`), so the swap happens before paint. Without the cookie or
without JavaScript the header says "Login". Both buttons go to `/sign-in`, which hands over to the app's
`/?sign-in`: the app opens for a browser with a session and signs in any other. The cookie is in the
privacy policy (`src/i18n/pages/privacy.ts`, "Anmeldestatus").

## Blog

**Where posts come from** ([ADR-0155](../../docs/adr/0155-the-website-blog-is-edited-in-a-self-hosted-payload.md)).
The blog's pages (`/blog/`, its category pages, every post, the feeds, `/sitemap-blog.xml`,
`/llms.txt`) are rendered on request. With `CMS_URL` and `CMS_API_KEY` set, they read the posts
from the CMS, Payload (`apps/cms`), so a post a publisher publishes there is on the site
within a minute, without a build: `src/lib/cms.ts` keeps the live posts in memory for 60 s,
serves the last good copy while it refreshes or when the CMS is down, and drops them when the
CMS calls `POST /api/cms/revalidate` (bearer `CMS_REVALIDATE_TOKEN`) because what is live
changed. A post in the CMS holds both languages in one document, so its twin is never a slug
typed by hand. Its body is Lexical rich text, drawn node by node by `src/components/RichText.astro`
(texts escaped, links through a scheme allow-list, no raw HTML) with the same markup the MDX
pipeline gives the same content, and its blocks by `src/components/PostBlock.astro`, each one a
component of the design system: the figures in `src/components/figures/`, an image, a product
screenshot, a gallery, a callout, a quote, a call to action, code, and the contracted blocks in
`src/components/blocks/`. A block's props come from `src/lib/post-blocks.ts`; adding a block is
`apps/cms/README.md`, "Adding a block". A former slug answers with a 301. `CMS_PUBLIC_URL` is
where browsers load its images, in the CMS's sizes, and the only origin the CSP adds (`img-src`).

**Live preview.** `/blog/preview/` and `/en/blog/preview/` show a draft inside the CMS's admin
panel: the panel frames a link the CMS signed for one post and one hour, the page asks the CMS
for exactly that draft (`src/lib/cms-preview.ts`; the website holds no credential that reads
drafts), and reloads when the panel saves. It is never indexed or cached, and only the CMS's
origin may frame it (`runtime/security-headers.mjs`).

**Without a CMS** (`CMS_URL` unset: a local build, CI, every check) the same routes serve the
fixtures, the MDX posts in `src/content/blog/<locale>/<slug>.mdx` (schema in
`src/content.config.ts`). They were the blog's source before the CMS, and `apps/cms`'s import
(`task cms:import`) writes them into a CMS keyed by slug. A fixture's file name is its slug;
`translationSlug` names its twin. Drafts are served only with `PUBLIC_INCLUDE_DRAFTS=1`.

Every fixture's frontmatter, checked by the schema:

| Field | Required | Holds |
|---|---|---|
| `title` | yes | The heading; a soft hyphen (`\u00AD` in a double-quoted string) marks where a long compound may break, and is stripped for `<title>`, JSON-LD and the feed |
| `description` | yes | The lead under the heading, the card text, the meta and feed description |
| `pubDate` | yes | `YYYY-MM-DD`; sorts the listing, dates the sitemap and JSON-LD |
| `draft` | no (`false`) | `true` keeps the post out of every build except `PUBLIC_INCLUDE_DRAFTS=1` |
| `category` | yes | `product`, `practice` or `technology` (below) |
| `cover` | yes | The id of the post's cover in `src/assets/covers/` (below), the same in both translations |
| `translationSlug` | no | The other locale's slug |

**Categories.** Three, defined once in `src/lib/categories.ts`: `product` (Produktfeatures /
Product features), `practice` (Praxiserfahrungen / From practice) and `technology`
(Technologie / Technology). The id is English and stored in the post's `category`; the URL
segment is the label in each language (`/blog/praxiserfahrungen/`, `/en/blog/from-practice/`),
so a category page names its twin for the language switch, hreflang and the sitemap. A post
slug may not equal a segment, because both live at `/blog/<x>/`. The first two categories,
Journal and Bautagebuch, redirect to Praxiserfahrungen and Technologie
(`RETIRED_BLOG_CATEGORIES` in `redirects.mjs`).

**Covers.** Every post names its `cover`, a line drawing in `src/assets/covers/<id>.svg`
shared only with its translation; the schema fails a post without one. In the CMS a post may
instead take an uploaded image (`coverType: image`), cropped at its focal point by the CMS's
`cover` and `share` sizes, with its alt text and the AI mark when a model made it; the
CMS's list of drawings is held to this folder by `apps/cms`'s tests. `src/lib/covers.ts`
puts the drawing in the shared frame (ground, module grid, hatch), `PostCover.astro`
inlines it on the card (the whole 3:2 canvas) and under the post's lead (the 1200 × 630
band), styled by the brand's `covers.css`, and `src/pages/media/covers/[id].png.ts` renders
the band to `/media/covers/<id>.png` at build time with sharp, the post's `og:image` and
JSON-LD `image`. How to draw one: [`packages/brand/docs/blog-covers.md`](../../packages/brand/docs/blog-covers.md).

Screenshots of every route for a PR: `bun run capture` (see [visual screenshots](../../docs/ux/visual-screenshots.md#website-targets)).

## Contributor rules, in full

The full form of the rules in [`AGENTS.md`](AGENTS.md), with their reasons and checks.

| When you | You must | Why |
|---|---|---|
| Need a style change | Change `packages/brand` (tokens or `css/components.css`), then run `node packages/brand/sync.mjs` | `src/styles/brand/` is a generated copy. A hand edit is overwritten by the next sync and fails `--check`. |
| Need a brand string (name, claim, address, e-mail, domain) | Read it from `src/lib/identity.ts`; in copy write `{name}` and pass it through `withName` | A typed name breaks at the next rename. |
| Add a page or a string | Provide `de` and `en`. Page copy in `src/i18n/pages/<key>.ts`, markup in `src/views/<Page>View.astro`, two thin route files (`src/pages/<de-path>.astro` and `src/pages/en/<en-path>.astro`). A new route is one row in `src/i18n/paths.ts`. Shell strings go in `src/i18n/ui.ts`. | The English dictionary is typed `typeof de`, so a missing key fails `astro check`. |
| Build a page or a block | Use only the components in `src/components/` and the tokens | The design system is the one source. A new visual needs a design-system change first. |
| Add a value (colour, size, spacing) | Use a token from `src/styles/brand/tokens.css`, never a literal | Spacing comes from the `--space-*` scale; no new colours or sizes in `site.css`. |
| Write German copy | Follow the German copy rules in [`packages/brand/README.md`](../../packages/brand/README.md) | Sie-form, colon gendering, no exclamation marks, buttons start with a verb, no AI jargon. |
| Name a file, a component or a class | `PascalCase.astro` for a component, kebab-case for everything else ([`naming.md`](../../docs/contributing/naming.md#casing-and-form)) | Review. `ui-button`, `DuoCards`. |
| Add an image | A photo or screenshot the page renders goes in `src/assets/media/` as the full-resolution master (3840 px long edge at most, never shrunk by hand, sRGB; at least as many pixels as its widest drawing needs, README "Media"), is exported from `src/lib/media.ts` and is rendered with Astro's `<Image>` and its `widths` and `sizes`. Only a file that must keep a fixed address (a logo, the share card) goes in `public/media/`. English kebab-case name, and a row in the table in `README.md`. No CSS filter on a photo: text on it gets its contrast from the design system's scrim | The table is how a reader finds out what a file shows. A phone must not download a 3840 px master, and a retina screen must not get a blurry one: a master narrower than its drawing in device pixels is enlarged and looks soft. A filter that darkens or tints a photo leaves it dull and colour-shifted |
| Add an AI-generated image | Mark it with the `AITag` component | The design system requires the mark. |
| Write a blog post | Write it in the CMS (`apps/cms`, ADR-0155): both languages live in one post, and a person with the Publisher role publishes it. A new cover drawing is a pull request: `src/assets/covers/<id>.svg`, drawn by [`packages/brand/docs/blog-covers.md`](../../packages/brand/docs/blog-covers.md), and the same id in `COVER_DRAWINGS` (`apps/cms/src/fields/choices.ts`) | `src/lib/cms-choices.test.ts` fails a CMS cover, category or call-to-action list that differs from this app's; `src/lib/covers.test.ts` fails a drawing outside the system |
| Change the MDX fixtures in `src/content/blog` | Keep them a faithful offline copy: give a fixture a `category`, a `cover`, and set `translationSlug` to its twin's slug | The content schema; `apps/cms/tests/import-blog.test.ts` fails twins that do not name each other or disagree, and MDX the CMS cannot hold |
| Render something new from the CMS | A block: its config in `apps/cms/src/blocks/`, its props in `BLOCK_PROPS` (`src/lib/post-blocks.ts`), its component in `src/components/PostBlock.astro` (`apps/cms/README.md`, "Adding a block"). A node of the rich text: `src/components/RichText.astro`. CMS text reaches the page only through these two components, never as raw HTML | `src/lib/rich-text.test.ts` fails a CMS block without props here or without a component in `PostBlock.astro` |
| Edit a legal page (`/datenschutz`, `/impressum`, the English twins) | Leave no bracketed placeholder (`[14 Tagen]`, `[EU]`); a value nobody verified is marked `TODO(owner):` and listed in the pull request | Nothing yet: `scripts/check_brand_rules.mjs` at the repo root does not look for brackets |
| Write a component that scripts | Keep the script in the `.astro` file's `<script>` (Astro bundles it to `/_astro/`) and keep state in attributes. Use no `is:inline` with a body and no inline event handler | No React, no framework runtime. The Content-Security-Policy's `script-src` allows no inline script (`runtime/security-headers.mjs`), so one is blocked in production. |
| Add a call to action, a form or a link worth measuring | Pass `cta`/`ctaLabel` to `Button` or `TextLink` (or `area` to `CTABand`), `id` to `MailForm`; let PostHog's autocapture do the rest. A custom `posthog.capture` only for what autocapture cannot see, named in English snake_case and added to README "Analytics" | Buy, don't build: the SDK records clicks, page views, scroll depth, UTMs and web vitals itself. No event may carry what a visitor typed. |
| Put text on a photo | Add its selector to `PHOTO_TEXT` in `scripts/check-accessibility.mjs` | axe cannot measure text on images; that list is how the gate measures it (4.5:1 against every pixel). |
| Change what the page stores, sends or shows to PostHog | Change `src/i18n/pages/privacy.ts` in the same commit | The privacy policy states exactly what `runtime/web-analytics.mjs` configures. |
| Move, rename or remove a public address | Give the old address a fate in `redirects.mjs` (301 in one hop to the page that answers it now, or 410) and run `bun run build && bun run check:routes` | `src/lib/route-fates.test.ts` fails a target that is not a page or is itself redirected; nothing catches a forgotten old address but this row. README, "SEO" |
| Add a page, for search | Its row in `ROUTES` puts it in the sitemap with its twin; add its view and copy file to `PAGE_SOURCES` in `sitemap.mjs` for its date; pass its FAQ items to `BaseLayout` as `faq` | `bun run check:structured-data` fails an FAQ without `FAQPage` and an inner page without breadcrumbs |
| Change a page | Run `bun run build && bun run check:a11y` | WCAG 2.2 AA is the bar; the gate fails on any axe finding. |
