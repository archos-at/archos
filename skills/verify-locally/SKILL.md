---
name: verify-locally
description: Use when proving a UI or BFF change in the running app as a signed-in user, or exploring an area for bugs, before you push.
---

# Verify locally

Prove a change the way an architect meets it: in the real app, signed in, on the
local stack (`docs/contributing/local-stack.md` holds its ports, users and
limits). Two modes, and a change to what a person sees gets both: **drive** the
journeys in [`features/`](features/README.md) with `agent-browser`, then
**explore** the area with Bombadil, which clicks and types at random for minutes
and checks invariants after every step.

## Launch

```bash
LOCAL_STACK_UI_MODE=production task local:up   # explore needs this; the first build takes about 2.5 min
task local:up                                  # driving alone: next dev, 20 to 75 s
COOKIE=$(task local:session -- anna 2>/dev/null)
```

"==> up in N s" means every process answered its health check. The production
UI serves the build it made at `up`: after you change code, `task local:down`
and `up` again to rebuild. `next dev` compiles each page on its first visit
and reloads it on every edit, which is what you want while iterating and what
breaks an exploration, so `task local:explore` refuses it.

A fresh office has no projects, no notes, no chats. Every journey starts from
that and creates what it needs. For a clean slate, `task local:down`, then
start with a new `LOCAL_STACK_DIR`; never delete a directory holding evidence.

## Doctor

Run it before the first drive and again after anything surprising:

```bash
task local:status
curl -s -o /dev/null -w '%{http_code}\n' -H "cookie: wos-session=$COOKIE" http://localhost:3000/api/user/memory   # 200
agent-browser open http://localhost:3000/app/projects && agent-browser wait 5000 && agent-browser eval 'performance.now()'
```

The last number must exceed 5000. A smaller one means the page reloaded while
you waited: under `next dev`, its HMR socket is stuck sending `restart` for one
chunk, every page reloads every second or two, and nothing on the page can be
driven. `task local:down && task local:up` clears it; the data stays.

## Drive

```bash
agent-browser cookies set wos-session "$COOKIE" --url http://localhost:3000 --http-only
agent-browser open http://localhost:3000/app/memory
agent-browser snapshot -i      # interactive elements with @refs; act on those
```

Use the handles each feature file names: a `data-testid` first, then a role
with its accessible name. Anna's interface language is English; match copy with
both languages (`/^(Add note|Notiz hinzufügen)$/`) when a journey switches it.
Open pages and let them settle by waiting for a handle. `/api/stream` answers
403 for as long as the page is open (the `collaboration` flag is off), which is
noise, not a finding.

## Explore

```bash
EXPLORE_MINUTES=10 task local:explore -- /app/memory    # start where the change is
```

Bombadil starts at that path as anna and stays on the origin. It checks every
export of `scripts/local-stack/bombadil/spec.ts` after each step:

- Bombadil's own defaults: no uncaught exceptions, no unhandled rejections, no `console.error`, no 4xx or 5xx document.
- Ours:
  - `staysSignedIn`
  - `noErrorToasts`
  - `loadingSettles`: `aria-busy` clears within 60 s
  - `blankPageRecovers`
  - `noRawTranslationKeys`
  - `noLeakedJsValues`
  - `noHorizontalPageScroll`

Sign-out, leaving the office and deleting the account are made inert the
moment they render, since Bombadil clicks a point it read a moment earlier and
a menu still opening moves them under it. Everything else is fair game,
deletes included, which is why it runs on a throwaway office: it fills the
office with projects, notes and chats named in random Unicode, and changes
anna's own settings, her interface language among them. Drive the journeys
before you explore, or on a fresh `LOCAL_STACK_DIR` after. When your change has an invariant (a count that matches a
list, a toast that names what it did), add it there as a property.

The run prints each violation with the state's values, and where the trace
went. Read a violation before believing it:

```bash
B=~/.cache/bombadil/0.8.0/bombadil
$B trace <trace> --json | jq -c 'select(.metadata.violations != []) | {index, url: .metadata.state.url}'
$B trace <trace> --state 140..146 --screenshots /tmp/shots   # the steps before it, as images
```

Then reproduce it in `agent-browser` with the same steps. Report only what
reproduces there. These are Bombadil's, not ours:

| What you see | Why |
|---|---|
| A click on the sidebar while a modal is open lands on `/app` or a new chat | its click points ignore the backdrop; the click closed the modal, by design |
| One blank state right after `Back` or a redirect | captured mid-navigation; `blankPageRecovers` only fires if it lasts 15 s |
| `--reproduce` diverged | the database kept the first run's data; replay only on the stack directory the run started from |
| A hydration mismatch on every load | Bombadil's default instrumentation rewrites the inline payload scripts; `explore.sh` turns instrumentation off, so this means someone turned it back on |
| `Error: no actions available` | nothing clickable was left; the trace's last state shows the page. A session ender that got through is a gap in `ENDS_THE_SESSION` in `spec.ts` |
| `Error: no actions available` on `about:blank`, right after a click on `Zurück` / `Back` | its tab starts at `about:blank`, and the back link goes back in the browser's history |
| `noErrorToasts`: „Die Anmerkungen konnten nicht abgelegt werden“, „The upload failed.“ or another write that stores a file | the local stack runs no object storage (`SEAWEED_ENDPOINT is not set` in `logs/gateway.log`); check that line before treating the toast as a finding |

## Evidence

Put captures under `evidence/<feature>/` in the stack directory (`task
local:status` prints it as `data`), never in the repository:

```bash
EVIDENCE="$(task local:status 2>/dev/null | awk '$1 == "data" {print $2}')/evidence"
agent-browser screenshot "$EVIDENCE/memory/after-reload.png"
```

For each journey, capture the screen after the action and read the side effect
back through its API with curl (the route is in the feature file). For an
exploration, keep the trace path and the violation, with its screenshots. A
capture for the pull request is attached there
(`docs/ux/visual-screenshots.md`).

## Cleanup

```bash
agent-browser close
task local:down          # stops what local:up started, from its pid files; data and evidence stay
```

Bombadil exits on its own at `EXPLORE_MINUTES`. If you stopped one early, stop
its Chrome with it: `pkill -f "bombadil browser test"`.

## Keeping it true

The feature map rots as the app changes. `/maintain-verification-skill` audits
it against the source and drives every feature once.
