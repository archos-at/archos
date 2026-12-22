# Contributing

## Setup (run once)

```bash
.venv/bin/prek install --force   # --force replaces a hook pre-commit installed
```

**Editor:** the UI, the CMS and the Pulumi program type check with tsrs, the Rust
port of TypeScript 7.1 (ADR-0209); only the website's `astro check` is still TypeScript 6. In VS
Code, install the **TypeScript 7** extension (`TypeScriptTeam.native-preview`)
and run *TypeScript: Enable TypeScript 7*, or the editor keeps reporting
TypeScript 6's view of the code.

## Release notes

```bash
task release:note -- re-index-projects   # creates releasenotes/notes/<slug>-<hash>.yaml
task release:lint                        # the same check CI runs
```

Write it for the architect using the workspace: plain sentences, no issue numbers, no
file or component names. A PR that genuinely changes nothing a user can observe
carries the `no-release-note` label instead.

## Local validation

- First time here: `task setup` (backend venv, UI deps, Pulumi deps; the file service's crates where `cargo` is installed).

- Everything at once: `task verify` — this is the merge gate: repo lint plus the
  same per-tier groups CI runs (`be:verify` with its coverage gate, `workspace:verify`,
  `infra:types`). `task verify:fast` runs the part of it your change can break (the tiers and UI
  specs the diff against `origin/develop` reaches), without the production builds.

## CI and the merge gate

- A pull request gets the light checks. The test shards, suites, Hatchet tests
  and image builds run on the push to `develop` after the merge, which the deploy
  to staging waits for. Label a pull request **`ci:full`**, then push or use **Re-run all jobs**,
  to run them before the merge.

## Secret scanning

- Mark a one-off false positive inline with a `gitleaks:allow` comment on the
  flagged line, in the same commit that adds the line. The scan reads every
  commit, so a marker added later leaves the original commit flagged.
