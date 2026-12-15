# packages/brand: the corporate design

The one source for how the product looks and what it says in its public copy. The
website and the workspace UI read committed copies of the built files, so a token
or a brand string changes here and reaches every surface on the next sync.

## Layout

| Path | What it is |
|---|---|
| `tokens.json` | **Source of truth** for colours, type, spacing, radii, strokes, layout, motion, and (group `document`) the slots of the design system the agent's files take their look from ([file-design-system.md](../../docs/design/file-design-system.md)). Every token carries its `usage` in German; a token with `"scope": "app"` belongs to the workspace only (see [Two layers](#two-layers-website-and-app)). A scalar with `supports` and `fallback` takes the fallback everywhere and its `value` inside `@supports (<supports>)`. |
| `identity.json` | Every brand string: name, claim, legal entity, address, e-mail, domain, hosting city. |
| `css/components.css` | Hand-maintained component classes (prefix `ui-`). Values come from the tokens. |
| `css/motion.css` | Arrival on load and on scroll: the hero's entrance, the one unveiled drawing, the timeline's line, and text arriving (`data-reveal`). Values come from the tokens; the website's `src/scripts/reveal.ts` decides when a block goes. |
| `css/covers.css` | The blog covers' pens and fills (`ui-cover`), from the tokens: [docs/blog-covers.md](docs/blog-covers.md). |
| `css/status.css` | The website's 404, 410 and 500 pages (`ui-status`): the layout, and the motion of their drawings, which use the covers' pens. The workspace draws the same scenes on its own tokens (`apps/workspace/ui/styles/status-drawing.css`). |
| `css/blocks.css` | The content blocks of a blog post (`ui-chart`, `ui-figures`, `ui-compare`, `ui-annotated`, `ui-legal`, `ui-qa`, `ui-takeaways`): the website's `src/components/blocks/`, one sheet each in `docs/components/`. Chart series are steps of the one ink, validated as an ordinal ramp ([Chart.md](docs/components/Chart.md#farbe)). |
| `fonts/` | The two WOFF2 files (General Sans variable, Switzer Semibold). The static TTFs the agent's files embed are in `packages/document-design/default/fonts/`. |
| `assets/logos/` | Client logos in grey (Pilotbüros, funding logo). The brand video is not here; it lives with the website. |
| `docs/components/` | One Markdown rules sheet per component, plus `ColorUsage.md`. |
| `docs/blog-covers.md` | The blog's cover format: canvas, frame, pens, composition, and how to draw the next one. |
| `docs/brand-basis.md` | What the brand says and stands for (Markenbasis): positioning, mission, values, antonyms, tonality, Belegpflicht, image families, logo clear space and minimum size, and which source wins when the Markenbasis and the design system disagree. |
| `build-tokens.mjs` | Builds `dist/document-colors.json` (the light colours for printed and Office documents) and `dist/tokens.css` (the website layer: shared tokens only) and `dist/tokens.vars.css` (the app layer: every token, app-scoped ones included, as variables prefixed `--ds-`, dark under `.dark` too) from `tokens.json`, and copies `css/` and `fonts/` into `dist/`. It also writes the brand default's design system, `packages/document-design/default/design.json`, from the `document` group, aliases resolved to their light value, with the name from `identity.json`. The workspace imports `tokens.vars.css` and maps its own names onto it rather than typing a value. |
| `sync.mjs` | Copies each app the files of its layer (`TARGETS`) and deletes any it no longer receives; copies `identity.json` alone into the agent's package (a `shared` target: nothing else there is touched); writes the product's name into the files listed in `name-copies.mjs`. `--check` writes nothing and fails on a stale, missing or unexpected file. |
| `name-copies.mjs` | The files that must spell the product's name as a literal (the service worker's fallback title, the icons' SVG `<title>`). `sync.mjs` fills them from `identity.json`, so a rename is still one edit (ADR-0149). |
| `dist/` | Built output, committed on purpose (see the root `.gitignore` negation). |
| `mark.svg`, `build-brand-assets.mjs`, `outline.mjs` | The app icon and the share card. The icon is typographic: the name's initial in Switzer Semibold, outlined (`outline.mjs`, with the website's fontkit), ink on the warm white, inverted for dark and maskable ([brand-basis.md](docs/brand-basis.md#app-icon)). `build-brand-assets.mjs` writes the master `mark.svg` from `identity.json` and the font, copies it into both apps, renders every favicon and manifest icon and the 1200 × 630 share card (wordmark and tagline) with the website's sharp; `--check` fails when the master, a copy or the inline glyph in `apps/workspace/bff/brand.ts` drifted, or after a rename until it is re-run. The master's `<title>` is the token `{productName}`; every copy gets the name from `identity.json`. |
| `email-signatures.mjs`, `signatures/` | The founders' email signatures, text only, generated from `identity.json` (`--check` runs in the website's `bun run check`). Paste the HTML into the mail client. |
| `art/riso/` | The riso print kit (moved from the retired public site): its committed outputs are the app's empty-state vignettes; everything else exports to the gitignored `out/`. [`art/riso/README.md`](art/riso/README.md) |

Apps receive copies, not imports: neither Docker build sees `packages/`.

| Copy | Receives |
|---|---|
| `apps/website/src/styles/brand/` | `tokens.css`, `components.css`, `motion.css`, `covers.css`, `status.css`, `blocks.css`, `fonts/`, `identity.json` |
| `apps/workspace/shared/brand/` | `tokens.vars.css`, `fonts/`, `identity.json` |
| `packages/agent/src/agent/common/` | `identity.json` only: `agent.common.brand` reads the name from it |
| `apps/agent-host/src/agent_host/drawings/brand/` | `fonts/`, `identity.json`: the title block of the sheet a DXF is drawn on, and its „Erstellt mit …“ line (ADR-0152) |
| `apps/code-runner/src/house-style/brand/` | `document-colors.json`: the light colours, aliases resolved, which the runner's `house-style` module builds the agent's decks, PDFs, Word and Excel files from |
| `apps/workspace/shared/document-design/` | `default/`: the brand default's design system as the run mounts it (`design.json`, `README.md`, `fonts/`, `manifest.json`, `build/`), compiled by `compiler/`: a copy of `packages/document-design/src/`, which the BFF compiles office design systems with |

## Two layers: website and app

> Since 2026-11-22 ([ADR-0192](../../docs/adr/0192-archos-design-governs-the-app-as-well-as-the-website.md)) the app follows this system too. The app-scoped shadow and radius tokens below are what the migration retires; what the app needs beyond the website becomes the design system's app part.

The design system 3.0 began as a website system: square shapes, 4px controls, no shadows.
Until ADR-0192 the workspace kept a softer shape language of its own, and the app's surfaces
still wear it until the migration moves them. New work follows the shared rules; where the app
needs a treatment the website does not, it becomes part of the design system's app part rather
than a rule of the workspace's own (`docs/design/design-language.md` names the sections this
covers). Both layers come from `tokens.json`, kept apart by scope:

| Layer | Tokens | Reaches |
|---|---|---|
| shared (no `scope`) | colours, type, spacing, strokes, layout, `focus-ring`, `glass-blur`, `radius-none`, `radius-md`, motion | website (`tokens.css`) and app (`tokens.vars.css`, as `--ds-*`) |
| app (`"scope": "app"`) | `shadow-raised`, `shadow-floating`, `shadow-modal`; the radius ladder `radius-inline`, `radius-control`, `radius-surface`, `radius-overlay`, `radius-bubble`, `radius-full` | app only |

The website copy holds no app token, so `var(--shadow-raised)` on the website resolves to
nothing, and `scripts/check_brand_rules.mjs` fails it before it ships. Motion is shared, not
app-only, because the website's component CSS reads it.

**Radius names mean one size each.** The design system's `radius-md` is 4px (controls), and
here it keeps that name and that value: code ported from the handover reads `var(--radius-md)`
and gets 4px. The app's ladder has names of its own, so no name means two sizes:

| Token | px | Where | Workspace utility |
|---|---|---|---|
| `radius-none` | 0 | website: images, cards, fields, sections; app: list rows | – |
| `radius-md` | 4 | website: buttons, gallery controls, AI tag, play button | – |
| `radius-inline` | 4 | app: kbd, checkbox, a tag inside a field | `rounded-inline` (Tailwind `rounded-sm`) |
| `radius-control` | 4 | app: buttons, fields, selects, tabs, list items | `rounded-control` (`rounded-md`) |
| `radius-surface` | 8 | app: cards, panels, list containers, toasts, tables, code blocks, menus | `rounded-surface` (`rounded-lg`) |
| `radius-overlay` | 14 | app: dialogs, popovers, sheets, command palette | `rounded-overlay` (`rounded-xl`) |
| `radius-bubble` | 14 | app: chat messages and the composer | `rounded-bubble` |
| `radius-full` | 9999 | app: chips, badges, counts, avatars, dots, switches | `rounded-full` |

Until 2026-10-29 the package called 4px `radius-sm` and gave `radius-md` the app's 6px. That
was a trap: the same name meant 4px in the handover and 6px here, and nothing failed when a
rule ported from the handover picked it up. From the old names: `radius-sm` → `radius-md`
(website) or `radius-inline` (app); old `radius-md` → `radius-control`; `radius-lg` →
`radius-surface`; `radius-xl` → `radius-overlay`.

## Workflow

1. Edit `tokens.json`, `identity.json` or a file in `css/`.
2. `node packages/brand/build-tokens.mjs`, which regenerates `dist/`.
3. `node packages/brand/sync.mjs`, which writes the app copies.
4. `node packages/brand/sync.mjs --check` must exit 0. CI runs it.

Add a target by adding its directory to `TARGETS` in `sync.mjs`.

## Rules the package carries

- **Brand strings are copy.** They come from `identity.json`, never typed into code, class names or tokens. A rename edits `identity.json` and runs `sync.mjs`; `tests/test_product_name_parity.py` runs that drill on a scratch copy.
- **Names are English and brand-free.** Class names, tokens, files and component names never carry the product name. `ui-button`, `ColorUsage`, `--ink`.
- **Tokens are the only values.** No colour, size, space or radius outside the tokens. Spacing comes from the `--space-*` scale (4px base). Component-internal measures the handover fixes in px and the scale has no step for (20px row padding, 28px form gap, 40px card padding, 56px and 80px post gaps, 9px button padding) stay literal, as in the handover's own CSS; a value the scale has is written as its token.
- **Edit a token, not a copy.** `dist/` and the app copies are generated; the header of `tokens.css` says so.

## Design rules (summary)

Full text: the component sheets in `docs/components/`.

**Colour**

- White (`--surface`, #fafaf9) carries the page; black (`--ink`, #0f0e0d) carries the content and the one action. Neither is pure #ffffff or #000000.
- One light grey, `--surface-sunken` (#f2f1f0), marks bands. At most two bands per page, never next to each other.
- Rough share: 75 % white, 12 % light grey, 10 % black or dark, 3 % dark grey.
- No signal colours. `--markup` (red pen) appears only inside product screenshots.
- No shadows and no gradients on the website. The only blur is the glass header. The app uses three faint shadows (app scope: `shadow-raised` for what lies on a surface, `shadow-floating` for menus, popovers and toasts, `shadow-modal` for dialogs and sheets), read globally through the app's shadow utilities and never typed in a component.
- Dark theme (`data-theme="dark"`) is for the footer and at most one dark card per page.

**Buttons and actions**

- One primary (black-fill) button per area. Everything else is secondary (outline) or text.
- Hover is a colour step, not a shadow. Keyboard focus uses `--focus-ring`.

**Typography**

- General Sans, weight 500 for all content. Weight 420 only for the navigation and the small header buttons.
- The logo is the only element in capitals, set in Switzer Semibold.
- Hierarchy comes from size. Headings have generous line height, about 1.1; body about 1.4 to 1.5.
- Tracking is never tighter than 0, except the logo.
- Left-aligned, except large opening statements and the hero text (right-aligned).
- Mobile (below 768px) steps the display and heading sizes down; the component sheets give the numbers.
- Headings (`display-xl` to `heading-3`) wrap with `text-wrap: balance` and `overflow-wrap: break-word`, so no title strands a word and no long compound pushes a 320px page sideways. Headings break a word only at a soft hyphen (`&shy;`) the copy sets (`hyphens: manual`), never automatically, because an automatic break in a short word ("com-pares") reads as a fault. A German compound too long for a 320px screen gets its `&shy;` in the copy string.

**Layout and shape**

- Two widths: content in a 1280px container with 32px margins; header and hero image full width with 64px margins. Mobile margins are 16px.
- The website stays crisp: controls 4px (`radius-md`), images, cards, fields and sections square. The app has its own ladder ([Two layers](#two-layers-website-and-app)): the same kind of element always takes the same step; a radius inside another is the outer one minus the padding between them. Where the browser draws squircles (Chrome, Edge), the app makes every corner one at 1.841× its radius (`corner-shape`, `radius-scale`), which cuts as much of the corner as the round radius: the ladder keeps its round-pixel values, and Safari and Firefox draw it round.
- Lines only where they carry a function: field borders, underlines, FAQ and info list dividers, the timeline. No line between sections, and none under the header, also not while scrolling.
- Motion is quiet and architectural: the page is drawn as the reader arrives, then holds still; nothing bounces. Tokens `--duration-*` (`--duration-reveal` 800ms for an entrance), `--ease-settle`/`--ease-unveil`/`--ease-draft`, `--stagger-row`/`--stagger-word`/`--stagger-max`, `--travel-sm`, `--rise-bleed`, `--unveil-scale`; hover is `--duration-quick` (200ms) `ease-out`, the gallery 400ms, the duo cards 450ms, as handed over. Added beyond the handover, on purpose (`css/motion.css`), few moments and each with a reason. *The hero*, once on load: its headline's words rise out of their line (`MaskedWords`, 30ms apart) and its image is uncovered from the top edge, settling from 3% larger with the mask's sides held still. *Unveil*: the one drawing below the hero (the floor plan) is uncovered from its top edge like a sheet pulled off a drawing, at its own size, once it is decoded. *Draw*: the timeline's line is drawn step by step. A section intro arrives as one unit, and tiles, logos, a quote and a band's text arrive 8px up in 480ms, staggered among the siblings that arrive together. Photos, videos, cards and panels do not move: scrolling brings them in. A heading below the hero is never split into words. Nothing else on screen at load moves, a block reached by scrolling back up is simply there, an FAQ answer opens by height, the mobile menu settles in. With `prefers-reduced-motion`, without script and in print none of it runs and the still page is complete.

**Imagery**

- Real rooms, real people, product cut-outs on exactly `--surface-sunken`. No device mock-ups, no icons, no stock holograms.
- AI-generated images carry the `AITag` mark, bottom right.
- Every blog post has a cover: a line drawing on the 40-unit grid, drawn with the construction drawing's pens and one solid element that is the post's point ([docs/blog-covers.md](docs/blog-covers.md)).
- Pilot-office logos are grey, in `--line-strong`.

**German copy** (the product's public voice; the full voice, values and antonyms: [`docs/brand-basis.md`](docs/brand-basis.md))

- Address people with "Sie". Gender with a colon: "Planer:innen".
- Short, plain sentences. Planning language, not AI jargon: say "Modell", "Planstand", "Baurecht", not "LLM", "Agent", "Reasoning".
- ARCHOS is a Workspace or a Plattform, never a tool or a copilot, never a "KI-Workspace". The name is set in capitals and without ™, and in code it is always `{name}` from `identity.json`.
- Statement headings end with a full stop ("Kontakt."). Questions end with a question mark. Item labels in a grid or list (heading-3: "Hosting in Wien") take none, as in the reference.
- No exclamation marks, no emoji. Buttons start with the verb ("Demo anfragen").
- Be precise rather than absolute: promise only what the system does. Every number has a source (Belegpflicht). Name no certificate that does not exist.

## Rules the checks hold

A rule a person has to remember fails on a tired day. These are held by a machine; the rest
is review.

| Rule | Held by |
|---|---|
| App copies match the package; each app carries only its layer | `node packages/brand/sync.mjs --check` (website `bun run check`, CI) |
| The brand default's design system compiles, passes every check of the contract and matches its snapshots; its theme opens in real Office files and its Typst preamble compiles | `task pkg:test:document-design` (CI's packages job); its `print.css` loading General Sans in Chromium: `task website:verify` |
| No colour literal (hex, `rgb()`, `hsl()`) in the website's CSS, its `.astro` styles or the design system's stylesheets (`css/*.css`) | `scripts/check_brand_rules.mjs` |
| No shadow on the website except `--focus-ring` | same |
| No app-only token on the website; every `var(--radius-*)`, `--space-*`, `--shadow-*` … the website reads exists in its token copy | same |
| German copy: no exclamation mark | same, over every string in `apps/website/src/i18n` |
| No emoji or pictograph, no ™, the name never typed (always `{name}`) | same |
| Not "Copilot", "KI-Workspace", "KI-Tool", "LLM", "Reasoning-Modell", "revolutioniert", "nahtlos", "generatives Design", "alles ab" … (the list and each reason: `BANNED_TERMS`) | same |
| Statement headings end with a full stop | same (keys `title`/`heading` of a section) |
| AI-generated images carry the `AITag` in their frame | same, over the built pages (`AI_GENERATED_MEDIA`) |
| Class names, files and tokens carry no brand name | `scripts/check_brand_names.py` (`task lint:repo`) |

`bun run check` in `apps/website` runs all of these; the AI-tag rule reads `dist/`, so
`task website:verify` runs the check once more after `bun run build` with `--require-build`.
The rule functions are pinned by `scripts/check_brand_rules.test.mjs`.

## Where this package deviates from the handover, and why

The handover (design system 3.0) is the reference; these are the recorded differences.

| What | Handover | Here | Why |
|---|---|---|---|
| Radius names | `radius-md` 4px | `radius-md` 4px; the app's ladder under names of its own | 4px renamed to `radius-sm` was a trap (above) |
| App layer | none | app-scoped shadows and radius ladder, in the app's copy only | The workspace's softer level is chosen by the owner |
| Motion | hover, gallery, duo | plus the hero's entrance, one unveiled drawing, the timeline's draw, text arriving on scroll, FAQ height, mobile menu, as tokens | Quiet arrival; off with reduced motion |
| Line under the header | none | the website: none (a scroll hairline was removed on 2026-10-29). The app: one rule under a header that stays put while its page scrolls, the top bar above a project and a project page's header band (2026-11-12) | Handover: "Keine Trennlinien … auch nicht unter dem Header". In the app a pinned bar of presses over a list of presses read as the list's first row; the rule is its function there ("lines only where they carry a function") |
| CTA field on a phone | README: buttons side by side; reference site: they share the width and wrap | as the reference: side by side from about 400px, stacked full width at 390px and 360px | The reference site decides (`datensicherheit.html`, measured at 390 and 360); the port had forced a column at every phone width |
| Hero title on a phone | `display-xl` 44/46, hero sheet 40/44 | 40/44, shrinking with the viewport below 385px | The hero sheet and the reference site are the specific rule; „Architekturbüros.“ must fit 360px |
| Split note colours | hex literals | dark-theme tokens (`data-theme="dark"`), same values | Colours only through tokens |
| Tap targets on a phone | 34px controls | 44px for header buttons, footer, filter and split-page links | WCAG target size; nothing changes above 767px |
| Duo cards on a phone | min-height 0, body 360px | min-height 440px, body 390px | The handover's own README and the reference site |
| Video play button on a phone | 56px | 48px | Proportion on a 390px screen |
| Demo logos | page class `demo-logos` | `ui-split-logos`, part of `SplitPage` | Component classes carry the `ui-` prefix |
| Feature tiles on the data security page | whitespace only, on white | `variant="cells"` (`ui-features-cells`): each point a square cell on `surface`, on a full-width `ui-band` | Owner feedback 2026-11-05: the protections must stand apart from the rest of the page |
| Contact page columns | two-column feature grid, 32px apart | `ui-contact`: details in columns 1–5, form in 7–12 from 1024px, stacked below | Owner feedback 2026-11-05: the columns sat too close together |

## Contrast of the line tokens

Measured against WCAG 2.2 (1.4.11 asks 3:1 for the border of a UI component): `--line-strong` is #8a8784 on paper #fafaf9 at 3.42:1 and on the sunken surface at 3.17:1, and #75726e on the dark surface at 4.03:1. It passes, so field borders keep the design system's look and no token changed. `--line` (#e7e5e3) is a divider, not a component border.

## Logo file names

The client logos were renamed from German to English when copied. The mapping:

| Was | Now |
|---|---|
| `Pilotbuero_bewe-emp.svg` | `pilot-office-bewe-emp.svg` |
| `Pilotbuero_feld72.svg` | `pilot-office-feld72.svg` |
| `Pilotbuero_ZZ-architecture.svg` | `pilot-office-zz-architecture.svg` |
| `Pilotbuero_Gerner-Gerner-Plus.svg` | `pilot-office-gerner-gerner-plus.svg` |
| `Foerderung_aws_grau.png` | `funding-aws-gray.png` |

## Not here yet

- The brand video (WebM and MP4 with poster) is too large for the package. It lives with `apps/website`.
- Full-resolution photographs are kept outside the repository.
- A vector logo file does not exist yet; the wordmark is text in Switzer.

## AuthKit

`authkit/authkit.css` is the hosted sign-in page in this design. WorkOS cannot read `tokens.css`, so it carries the literals; paste it into an environment's branding as global custom CSS (or set `customCssElements.authkitGlobal` through the WorkOS API). Run `node packages/brand/authkit/build.mjs` and paste `dist/authkit.css`. It needs the TwoColumn sign-in layout with the content panel on the right and custom HTML `<div class="panel-photo"></div>`. Only sign-in and sign-up get that layout: the other steps (organization selection, MFA, magic code, e-mail verification) render the form column alone, and the stylesheet centres it. `https://<authkit domain>/ui-previews/organization-selection` (also `mfa-enrollment`, `auth-methods`) renders a step with the environment's CSS and no account, for checking a change. Staging has it; Production gets it at the rebrand. AuthKit loads only Google Fonts, so the type falls back to system sans there.
