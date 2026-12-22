# Visual screenshots (UI evidence)

A user-visible change is "done" only with visual evidence (see the
[definition of done](../contributing/definition-of-done.md)). That evidence
goes **in the pull request**, as an attachment. Nothing is committed to the
repo.

- **Capture:** the `agent-browser` skill — a native CLI driving a real Chrome.
- **Publish:** the `before-and-after` skill — formats the media and uploads it
  with `gh --attach`.
- **Targets:** the `/dev/*` preview routes under `apps/workspace/app/dev/`.
- **Committed artifacts:** none. That is the point.

Both skills are pinned in [`apm.yml`](../../apm.yml) and deployed by
`task agents:setup`. `before-and-after` lands at `.claude/skills/skill/`, not
`before-and-after/` — see the note in `apm.yml` for why.

## Why it is not a harness any more

The repo used to carry `apps/workspace/visual/`: a registry of 178 targets, a
capture harness, and 620 committed PNGs. It was removed because of what it cost
against what it bought.

It bought less than it looked like. **Nothing compared anything** — there was no
pixel diff anywhere in the repo, so the PNGs were never regression baselines.
The `visual-coverage` workflow only checked that a *new* `.png` file appeared in
a PR; it never opened one. Evidence reached reviewers as an `upload-artifact`
ZIP they had to download and unzip. Two PNGs out of 620 were cited by a doc.

It cost 620 files and 187 MB in the tree, and 348 MB of a 462 MB `.git` — 1303
blob versions across 33 regeneration commits. PNGs do not delta-compress, so
every regeneration stored every changed file in full, forever, in every clone.

An attachment gives a reviewer the image inline, in the place they are already
looking, and costs the repository nothing.

> The 348 MB is still in history. Deleting the files stopped the growth; it did
> not shrink existing clones. Only a history rewrite does that, and that is a
> force-push and a re-clone for everybody — a deliberate, scheduled operation,
> not something to slip into a feature branch.

## Setup, once per machine

```bash
task agents:browser            # installs the pinned agent-browser, then `agent-browser doctor`
agent-browser install          # downloads its own Chrome for Testing (not in a cloud session)
```

**Cloud sessions install it for you**, and use the image's Chromium instead of
downloading one. What is installed and how:
[agent-skills.md](../contributing/agent-skills.md#cloud-sessions-what-is-installed-and-how).

On Linux, `agent-browser install --with-deps` if the browser fails to launch.
`gh` must be **2.99 or newer** — `--attach` does not exist before that.

```bash
gh --version
```

## Capture

Start the dev server, then drive it. The preview routes render real components
from fixtures, so nothing else needs to be running.
A page behind a session (anything under `/app`) needs the whole app and a
signed-in user: [`task local:up`](../contributing/local-stack.md) runs it
locally with a minted session cookie, no WorkOS account needed.

```bash
task local:previews                     # next dev on :3311; task local:down stops it
```

It checks what a bare `next dev` fails on later, and stops with the fix: no
`node_modules` in a fresh worktree, too little free disk for Turbopack's cache
(ENOSPC, then every page 500), and the `agentUpgrade: false` that keeps
`next dev` from exiting under an agent. No `.env.local` is needed: under
`next dev`, `next.config.ts` fills placeholder AuthKit settings when none are set.
A capture in one language names it: `/dev/<name>?lang=de` (or `en`) wins over
the capture browser's own `Accept-Language`.

Ask the agent-browser skill for its own command reference before you improvise —
it is version-matched to the installed CLI, where these examples are not:

```bash
agent-browser skills get core --full
```

The recipe that reproduces what the old harness produced per target:

```bash
agent-browser open http://localhost:3311/dev/cards

# desktop, light
agent-browser set viewport 1200 900
agent-browser screenshot --full before-cards.light.png

# desktop, dark — BOTH the media query and the class, see below
agent-browser set media dark
agent-browser eval "document.documentElement.classList.add('dark')"
agent-browser screenshot --full before-cards.dark.png

# phone
agent-browser set viewport 390 844
agent-browser screenshot before-cards.mobile.png

agent-browser close --all
```

**Dark mode needs two things, not one.** The app keys off a `.dark` class as
well as `prefers-color-scheme`. `set media dark` alone flips the media query and
leaves the class behind, and you get a half-themed screenshot that looks like a
bug in the component. Set both, in that order, and give the repaint a moment
before capturing. An axe run is a capture too: run within about a second of
the switch, `color-contrast` reads a half-themed page (dark text tokens on a
dark ground, 1.09:1, on the heavy `worst-case` previews) and reports
violations that are not there. Wait about 2.5 s after switching the theme
before `axe.run` (measured 2026-11-03 on `/dev/inbound-mail?variant=worst-case`
and `/dev/mail-thread?variant=worst-case`: 85 findings at 400 ms, none at
2.5 s).

**Capture `--full` for anything taller than the viewport.** Before/after pairs
are laid out side by side, and equal-height full-page captures are what keeps
their tops aligned.

**The Next.js dev indicator is in the shot.** The floating badge in the bottom
corner is dev-server chrome, not your component. Turn it off in
`next.config.ts` (`devIndicators: false`) for a capture run, or crop it.
Next 16.4's devtools also float an orange „1 Insight“ pill (request
insights) that `devIndicators: false` does not hide; it lives in a
`<nextjs-portal>` element, so remove it before each shot:
`agent-browser eval "document.querySelectorAll('nextjs-portal').forEach((e)=>e.remove())"`
(seen 2026-10-27 in the E-Mail-Eingang captures).

## Every state at once

A pointer is over one thing at a time, so a capture of a page shows one hover.
`/dev/interaction-states` lays every interactive element of the kit out by
state (rest, pointer, pressed, keys, chosen) and marks each cell with
`data-force`; `scripts/capture-forced-states.mjs` forces that pseudo-class on
all of them through the browser's protocol (`CSS.forcePseudoState`), so one
image shows the real components under a real `:hover`, `:active` and
`:focus-visible`.

```bash
cd apps/workspace
CHROMIUM_PATH=/opt/pw-browsers/chromium node scripts/capture-forced-states.mjs \
  http://localhost:3311/dev/interaction-states ./states            # add --dark for the dark theme
```

It writes `page.png` and one image per family. Any preview can
be captured this way: wrap what should be shown in a state in an element with
`data-force="hover" | "active" | "focus"`, and narrow it to one descendant with
`data-force-target="<selector>"` (one tab of a strip). A pointer's state is
forced on the target and everything inside it, so a `group-hover` answers. The
keys' state goes to ONE control, the target or the first focusable element of
the cell that is drawn: forced on the cell, the capture showed a square frame
round the cell and not the control's ring, and forced on everything inside,
every glyph of a button drew its own outline (both seen 2026-11-11, and the
first was published as the product's focus ring before it was noticed). The script uses `playwright-core` and needs
`CHROMIUM_PATH` wherever Playwright has no browser of its own, which is every
cloud session.

A change to how any control answers the pointer is checked on that page, and a
new kind of control gets a row there: it is where a button that answers with a
shadow stands next to a row that answers with a fill.

## Publish

Capture a *before* from the base branch and an *after* from yours, then hand
both to the `before-and-after` skill. It writes one marked block into the PR
description and replaces that block on later runs, leaving the rest of your
prose alone.

The upload is `gh --attach`, which needs push access to the repository. The
underlying call, if you are doing it by hand:

```bash
gh pr comment 123 --attach './after.png#Cards gallery, dark'
```

Alt text goes after a `#`. The flag repeats, but not for the same file twice.
PNG, JPEG, GIF, WebP, SVG, MP4, MOV and WebM all work.

## Website targets

`cd apps/website && bun run capture` builds the site, serves it with the production server (`runtime/server.mjs`, headers and 410s as deployed), screenshots every route at 1440, 768, 390 and 360 px (full page, every lazy image loaded, no scrollbar, so a 390 shot is 390 px of layout) into `apps/website/.capture/` (gitignored), and stops. Flags: `--widths 1440,390`, `--only /en/`, `--out DIR`, `--base URL` (use a running server, skip the build). Cloud containers: `task website:capture` runs the same command; Chromium is taken from `AGENT_BROWSER_EXECUTABLE_PATH`, defaulting to `/opt/pw-browsers/chromium`. Attach the PNGs with `before-and-after`, never commit them.

## What is gone, and what replaced it

| Was | Now |
|---|---|
| `workspace:screenshots` | `agent-browser screenshot` against a running dev server |
| `visual/registry.mjs` targets | the `/dev/*` routes themselves; no second list to keep in sync |
| Committed PNGs under `visual/screenshots/` | attachments on the PR |
| `visual-coverage` workflow | nothing but a reviewer reading the attachment |
| `screenshot-preview` workflow and its bot commits | nothing; nobody commits screenshots |
| `visual/screenshots.manifest.json` staleness gate | nothing. A capture is taken against the branch under review, so it cannot go stale |
| `workspace:touch-audit` | `task workspace:phone-audit`, which discovers the routes from `app/dev/` |

The touch audit came back as `scripts/phone-audit.mjs`, run by hand (a CI gate
until 2026-11-25, when the lint rule `grid/touch-target` took over the 44px
floor): every `/dev` route at 390 and 360 with a touch screen, failing on a page
wider than the phone and on a control under 44x44 that
`ci/phone-audit-baseline.json` does not list. Scroll traps are not measured again. `mobile-affordances.spec.ts` still
holds the static half of the contract.

## Agents

Both skills carry their own instructions and fire on their own. Read them rather
than this file for command detail; this page is the repo's policy, they are the
tools' manuals.

The one rule that is this repo's and not theirs: **do not commit image files as
evidence.** If a capture belongs anywhere permanent, it belongs in a doc that
explains it, and that is a deliberate decision to argue for in review — not the
default, and never a gallery.
