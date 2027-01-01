# Contributing

[`AGENTS.md`](AGENTS.md) holds the setup, the checks and the rules, for people and agents alike. What it does not say:

- **Editor.** Install the TypeScript 7 extension (`TypeScriptTeam.native-preview`) and run *TypeScript: Enable
  TypeScript 7*, or VS Code reports TypeScript 6's view of the code (ADR-0209).
- **CI.** What passed on the same files is not run again, on the next push or on `develop` after the merge. Where files
  differ, the tests the change reaches run. Every suite runs in full each night and on `release/**`. The slow jobs
  (`AFTER_MERGE` in `ci/ci_depth.py`), image builds and the full backend suite run on the push to `develop`, and a red
  one there is reported in the issue "Images of develop are not published". Label a pull request `ci:full`, then push,
  to run them before the merge; do that for a change to one of those jobs themselves.
- **Release notes.** Write for the architect using the workspace: plain sentences, no issue numbers, no file names. A
  change nobody can notice carries the `no-release-note` label.
- **Secret scanning** reads every commit, so a `gitleaks:allow` comment goes in the commit that adds the line.
