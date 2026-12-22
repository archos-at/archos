# Contributing

Canonical entry point for developing on this codebase. The deep references live elsewhere
and are linked below; this file ties them together so the workflow is discoverable
from one place.

- Everything written down about this project, grouped by the question you
  arrived with: [docs/README.md](docs/README.md)
- How the system works: [docs/architecture/system-overview.md](docs/architecture/system-overview.md)
- How we work, in detail: [docs/contributing/README.md](docs/contributing/README.md)
- What an agent must act on while working: [AGENTS.md](AGENTS.md)
- The rules of how we work, with their cases: [docs/contributing/working-style.md](docs/contributing/working-style.md)
- What every change must do, and the check that fails it: [docs/contributing/obligations.md](docs/contributing/obligations.md)
- The bar every change must clear before it is "done":
  [docs/contributing/definition-of-done.md](docs/contributing/definition-of-done.md)

## Setup (run once)

```bash
task setup
```

It makes any checkout whole: a fresh clone, a git worktree, or one behind its
lockfiles. Run it again whenever a check names it;
`task setup:check` says whether it is whole and changes nothing. A worktree gets its own
`.venv` and `node_modules`, never a link to another checkout's, whose editable
installs point at that checkout's code. It also installs the git hooks, shared
by every worktree of the clone, so each commit runs the checks below with the
committing checkout's own tools.

The hooks run under [prek](https://github.com/j178/prek), a Rust drop-in for
pre-commit that reads the same `.pre-commit-config.yaml`. It runs hooks of equal
`priority` side by side: formatters first one by one, then the generators, then
every read-only check at once. A one-file docs commit took 40 s under pre-commit
and takes 2 s; all files, as CI runs them, 105 s and 36 s (measured 2026-12-03).
A hook that reads the whole tree names the files it checks in `files:`, not
`always_run`, so a commit that touches none of them skips it; CI still runs it.

**Why it matters:** CI runs `prek run --all-files` — it lints **every file
in the repo**, not just your diff. So pre-existing drift in files you never
touched (trailing whitespace, missing final newlines, dead markdown links) will
block your PR the moment your change triggers the lint job. Keeping the hooks
installed keeps the tree clean and stops that debt from accumulating one
untouched file at a time. If the whole-repo run flags pre-existing issues, fix
them in your PR (they are cheap and mechanical) rather than leaving the next
person to trip over them.

**Editor:** the UI, the CMS and the Pulumi program type check with tsrs, the Rust
port of TypeScript 7.1 (ADR-0209); only the website's `astro check` is still TypeScript 6. In VS
Code, install the **TypeScript 7** extension (`TypeScriptTeam.native-preview`)
and run *TypeScript: Enable TypeScript 7*, or the editor keeps reporting
TypeScript 6's view of the code.

## Branching

- Cut feature branches from `develop` (the integration branch). `develop` and
  `release/**` are the protected branches CI runs against. CI and the security
  scan also run on a pull request whose base is a `claude/**` branch, so every
  PR of a stack gets its gate before the one below it merges.
- One logical change per branch.
- One logical change per commit. When a feature trips over **correlated
  debt in shared code** (an extension point that is not actually generic), lift
  that defect in its own commit *in the same change* — do not bolt the
  feature onto the broken shared code and do not file the lift as later.
  YAGNI does not cover known defects on your path. The rule:
  [AGENTS.md](AGENTS.md) (“Correlated debt in shared code…”) and
  [adding a shareable resource type](docs/architecture/adding-a-shareable-resource-type.md) §5.

## Release notes

Every change a customer can notice ships with a release note in the same PR —
this is an obligation, enforced by CI's **Repo checks** job, not a
convention. Notes are written with `task release:note -- <slug>`
and published automatically when the PR merges, in German and English: every
note to the app's "What's new" for signed-in members, by week and product area;
the public changelog on the website shows only the weekly summaries
(ADR-0156). Each note names its area in its first line (`# area: documents`).

```bash
task release:note -- re-index-projects   # creates releasenotes/notes/<slug>-<hash>.yaml
task release:lint                        # the same check CI runs
```

Write it for the architect using the workspace: plain sentences, no issue numbers, no
file or component names. A PR that genuinely changes nothing a user can observe
carries the `no-release-note` label instead.

Full playbook: [docs/contributing/release-notes.md](docs/contributing/release-notes.md).

## Local validation

Run what your change touches before pushing (what you must be able to show
for each kind of change is in the
[definition of done](docs/contributing/definition-of-done.md)):

All commands live in the root [`Taskfile.yml`](Taskfile.yml) and the per-tier
files it includes in [`taskfiles/`](taskfiles/), and are run with
[go-task](https://taskfile.dev) (`npm i -g @go-task/cli`). CI calls the same
tasks, so there is no second copy to drift:

- First time here: `task setup` (backend venv, UI deps, Pulumi deps; the file service's crates where `cargo` is installed).
- File service (`apps/files`, Rust): install [rustup](https://rustup.rs) once, then `task files:verify`. Without it
  `task setup` and `task verify` skip the service with a notice and CI's Files job is the gate.
- Python backend: `task be:lint`, `task be:test`.
- Frontend: `task workspace:lint`, `task workspace:types`, `task workspace:test`, `task workspace:build` —
  or all four as `task workspace:verify`.
  `task workspace:analyze` is the build plus Turbopack's bundle analysis.
- Infra: `task infra:types`.
- Everything at once: `task verify` — this is the merge gate: repo lint plus the
  same per-tier groups CI runs (`be:verify` with its coverage gate, `workspace:verify`,
  `infra:types`). `task verify:fast` runs the part of it your change can break (the tiers and UI
  specs the diff against `origin/develop` reaches), without the production builds.
- Repo-wide hooks: `task lint:repo` (`prek run --all-files`) — ruff,
  markdown-link-check and more, configured in
  [`.pre-commit-config.yaml`](.pre-commit-config.yaml).

`task --list` shows everything with descriptions.

## Commits and PR titles

This repo uses Conventional Commits. The repo **squash-merges the PR title**, so the
PR title itself must be a valid Conventional Commit subject — the `Conventional
PR title` check ([`.github/workflows/pr.yml`](.github/workflows/pr.yml)) blocks
the PR otherwise. Allowed types:

`feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `ci`, `build`, `chore`, `revert`.

Example: `ci: replace SonarQube + CodeQL with a free in-CI security stack`. A PR
opened from the GitHub UI keeps whatever title it was given — fix the title, not
just the commits.

## Headless first

Every capability a person has in the workspace is an operation, and the agent's MCP server
offers agents what only the agent has: the office's workspace, the agent's domain
knowledge and the agent itself. A new route a person calls ships with its operation
in `apps/workspace/bff/agent-api/catalog/` in the same change (marked
`withheld` when it is product configuration, a proxied service, model compute
or screen state), or with a reason in `NOT_AN_AGENT_CAPABILITY`. Build the route, write the operation, then wire the
UI. `agent-reachability.spec.ts` fails the PR otherwise. Checklist:
[docs/contributing/headless-first.md](docs/contributing/headless-first.md).

## Opening a pull request

- Base it on `develop`, carrying only the files this change needs.
  `git diff --name-only origin/develop...HEAD` is the list a reviewer will see.
- Fill every section of the
  [template](.github/pull_request_template.md). **Validation** holds the
  commands you ran and their output, or the closing checklist from the
  [definition of done](docs/contributing/definition-of-done.md); "ran the
  tests" is not evidence. A UI change carries its captures as attachments
  ([docs/ux/visual-screenshots.md](docs/ux/visual-screenshots.md)).
- CI runs on the pull request itself, and every push updates its checks.

## CI and the merge gate

- A pull request runs every test its change reaches. The image builds and the
  agent-to-engine tests run on the push to `develop` after the merge, which the
  deploy to staging waits for. Label a pull request **`ci:full`**, then push or
  use **Re-run all jobs**, to run them before the merge.
- The single required status check is **CI OK**
  ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)): it passes only when
  every job this run needed succeeded or was skipped. How CI decides what to run,
  and why:
  [docs/contributing/ci.md](docs/contributing/ci.md).
- Security checks a change can fail are part of CI: gitleaks on every run,
  Semgrep on the findings a PR introduces, trivy on the image pins it adds.
  The weekly [`.github/workflows/security.yml`](.github/workflows/security.yml)
  scans everything else that can turn red without a code change (OSV-Scanner
  over every lockfile, every pin, the whole tree). What each tool blocks on:
  [docs/contributing/testing-and-verification.md](docs/contributing/testing-and-verification.md).
- Dependency-update PRs are opened by Dependabot
  ([`.github/dependabot.yml`](.github/dependabot.yml)).

## Secret scanning

Gitleaks scans every commit a PR adds, and a push's full history (CI's **Repo checks** job),
plus a weekly run over every branch ([`.github/workflows/security.yml`](.github/workflows/security.yml)). Its
allowlist is [`.gitleaks.toml`](.gitleaks.toml): test, doc, mock and fixture
paths, lockfiles and `.env.example`, one regex for placeholder words (`example`,
`dummy`, `changeme` and the like), and one exact literal, Pulumi's public secret
sentinel.

- Mark a one-off false positive inline with a `gitleaks:allow` comment on the
  flagged line, in the same commit that adds the line. The scan reads every
  commit, so a marker added later leaves the original commit flagged.
- For a finding already pushed, copy the `Fingerprint:` line from the job log
  into `.gitleaksignore` at the repo root.
- For fixtures that are re-recorded, add a path entry to `.gitleaks.toml`. Add a
  real exception there rather than weakening the scan globally.

## Documentation hygiene

Docs are part of the change — stale docs are a bug. Markdown links are checked in
CI by `markdown-link-check`, so:

- Use repo-relative links that resolve on disk (e.g. `../adr/0001-use-architecture-decision-records.md`),
  not guessed paths.
- Heading anchors must match GitHub's generated slug (lowercase, spaces →
  hyphens, punctuation dropped). Do **not** use non-breaking hyphens (U+2011) in
  headings — they silently break `#anchor` links written with a normal hyphen.
- **Internal** links and anchors are enforced in CI. **External** (`http(s)://`)
  links are intentionally *not* validated — `ci/markdown-link-check-config.json`
  ignores them, because third-party sites move, rate-limit, and block link
  checkers, which used to break CI on unrelated PRs. Keep external links correct
  anyway, but a stale external link will not fail the build.
