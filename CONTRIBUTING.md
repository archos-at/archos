# Contributing

[`AGENTS.md`](AGENTS.md) holds the setup, the checks and the rules, for people and agents alike. What it does not say:

- **Editor.** Install the TypeScript 7 extension (`TypeScriptTeam.native-preview`) and run *TypeScript: Enable
  TypeScript 7*, or VS Code reports TypeScript 6's view of the code (ADR-0209).
- **CI.** A pull request gets the light checks; the test shards and image builds run on the push to `develop`. Label it
  `ci:full`, then push, to run them before the merge.
- **Release notes.** Write for the architect using the workspace: plain sentences, no issue numbers, no file names. A
  change nobody can notice carries the `no-release-note` label.
- **Secret scanning** reads every commit, so a `gitleaks:allow` comment goes in the commit that adds the line.
