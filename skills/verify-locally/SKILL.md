---
name: verify-locally
description: Use when proving a UI or BFF change in the running app as a signed-in user, or exploring an area for bugs, before you push.
---

# Verify locally

Prove a change the way an architect meets it: in the real app, signed in, on the
local stack. Two modes, and a change to what a person sees gets both: **drive** the
journeys in [`features/`](features/README.md) with `agent-browser`, then
**explore** the area with Bombadil, which clicks and types at random for minutes
and checks invariants after every step.

## Launch

```bash
task local:up       # 14 s; 20 s more after a UI edit, about 2 min the first time
task local:check    # 90 s: the whole app works, with the usual flags and with all of them on
```

"up in N s" means a signed-in page rendered. Run `task local:up` again after an
edit: it rebuilds the UI and restarts the processes whose code changed, and
leaves the rest alone.

Each worktree has a stack of its own with its own ports. Set these two before
anything below, or you test another worktree's code:

```bash
APP=$(task local:status 2>/dev/null | awk '$1 == "open" {print $2}')
COOKIE=$(task local:session -- anna 2>/dev/null)
```

- A stand-in model answers every turn with one fixed text, and nothing leaves the machine. `LOCAL_STACK_LLM=provider task local:up` asks a real one with your `OPENROUTER_API_KEY`, and pays for it; files uploaded under one are not found by their text under the other.
- PDFs are read and found once `task local:files` has built the file service (seven to nine minutes, once per machine). Until then a double keeps files and reads plain text only.
- Scripts run (`script-run`, `script-read`, the agent's `execute`) once `task runner:install` has installed the code runner; the next `task local:up` starts it, boxed in with pasta and bubblewrap where the machine has them.
- An outside agent's way in is `/api/mcp`: `task local:flags -- +agent-mcp`, then `Authorization: Bearer $(task local:token -- clara 2>/dev/null)`.
- `LOCAL_STACK_UI_MODE=dev task local:up` puts `next dev` behind the same address, for watching an edit land. `explore`, `measure` and `check` refuse it.

A fresh office has no projects, no notes, no chats. Every journey creates what
it needs. When your change needs content, `task local:sample` makes it in 5 to 10 s: the
project `Wohnhaus Lindengasse` with plans in two indexes, a model, a photo, a
page, notes, an answered chat, an open point in Clara's inbox and a weekly task.
For a clean slate, `task local:reset`, which drops this stack's data and keeps
the evidence.

## Flags

A change behind a flag is proven with the flag on and with it off.

```bash
task local:flags                        # what is on
task local:flags -- +skills,-web-search # or all, default, none
```

They hold for the next session you mint and the next sign-in. The sign-in page
has the same switches.

## Doctor

Run it before the first drive and again after anything surprising:

```bash
task local:status
curl -s -o /dev/null -w '%{http_code}\n' -H "cookie: wos-session=$COOKIE" $APP/api/user/memory   # 200
agent-browser open $APP/app/projects && agent-browser wait 5000 && agent-browser eval 'performance.now()'
```

The last number must exceed 5000. A smaller one means the page reloaded while
you waited: under `next dev`, its HMR socket is stuck sending `restart` for one
chunk, every page reloads every second or two, and nothing on the page can be
driven. `task local:down`, then `up` again clears it; the data stays.

## Drive

```bash
agent-browser open "$APP/api/auth/signin?loginHint=anna%40testwerk.example&returnPathname=/app/memory"
agent-browser snapshot -i      # interactive elements with @refs; act on those
```

bert is a second admin, clara a plain member. Without `loginHint` the page asks
who to be.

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
before you explore, or after a `task local:reset`. When your change has an invariant (a count that matches a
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
capture for the pull request is attached there.

## Cleanup

```bash
agent-browser close
task local:down          # stops what local:up started, from its pid files; data and evidence stay
```

Bombadil exits on its own at `EXPLORE_MINUTES`. If you stopped one early, stop
its Chrome with it: `pkill -f "bombadil browser test"`.

## Keeping it true

When a journey here no longer matches the app, fix the feature file in the change that moved it.
