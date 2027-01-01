# Contributing

[`AGENTS.md`](AGENTS.md) holds the setup, the checks and the rules, for people and agents alike. What it does not say:

- **Editor.** Install the TypeScript 7 extension (`TypeScriptTeam.native-preview`) and run *TypeScript: Enable
  TypeScript 7*, or VS Code reports TypeScript 6's view of the code (ADR-0209).
- **Before a push**, run `task verify:fast`. It is the expected local check.
- **A full run**, whenever you want one: the label `ci:full` runs all a pull request's change touches, at once;
  `gh workflow run ci.yml --ref <branch>` runs everything, on any branch.
- **CI.** What passed on the same files is not run again. A pull request and a push to `develop` run the fast checks and
  the tests the change reaches. The slow jobs (`LEFT_TO_PROMOTION` in `ci/ci_depth.py`) and the full backend suite run
  on each promotion, which `deploy-prod` checks before it deploys, and every night, where a red run keeps an issue open.
  A change to one of those jobs themselves wants `ci:full`.
- **Release notes.** Write for the architect using the workspace: plain sentences, no issue numbers, no file names. A
  change nobody can notice carries the `no-release-note` label.
- **Secret scanning** reads every commit, so a `gitleaks:allow` comment goes in the commit that adds the line.
