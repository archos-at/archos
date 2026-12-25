# Code runner: `apps/code-runner`

A stateless HTTP service that runs one agent-written JavaScript (or TypeScript) ES module in a fresh
V8 isolate with no network, and returns the module's result and the files it wrote. It is the runtime
behind the agent's `execute` tool and the
MCP door's `script-run`, the same for an outside agent (`apps/workspace/bff/agent-api/script-run.ts`).

## Contract

- A tool may answer files. The caller sends each file's bytes as binary frames (the call's id in
  4 bytes, the file's place in the answer in 2, then a chunk) before the `tool_result`, which names
  them in `files: [{ name, mimeType, size }]`. The call resolves in the script with
  `files: [{ path, name, mimeType, size }]`, on disk under `/workspace/files/<call>/`. At most 30 MiB
  a file (the sandbox cannot read 32 MiB at once) and 50 MiB per run. A `tool_call` says
  `takesFiles: true`; a caller refuses a file answer to a runner that does not. Such a file is in the run's `files` only if the script changed it.

- `deleted` lists the files sent in that are gone after the run (removed or renamed), sorted. The
  agent removes them from the conversation's working files.

- A `.ttf` or `.otf` file sent under `/workspace/design/fonts/` is a face Typst can set text in
  ([Typst](#typst)). The runner treats `/workspace/design/` like any other input; the agent keeps it
  read-only and drops what a run changes there.

- `503 {error: "busy"}`: every slot is running a run, or the bodies being read already hold
  144 MiB, or the run failed because every browser of the renderer was in use. The
  caller retries; the run left nothing behind.

## Running and testing

```bash
task runner:install   # bun install --frozen-lockfile in apps/code-runner
task runner:test      # build, then node --test against a real workerd (and the browser image, Docker)
task runner:e2e       # build, then the agent's execute and present_draft tools against this server
task runner:serve     # build, then node bin/server.mjs on :8080
```

Every skill is a folder in the database (ADR-0206), seeded by a migration. `test/skill-scripts.test.mjs`
runs the folders `SKILLS_DIR` names, and skips without it. `task runner:test` sets it to the folders
the migrations seed, which `node build/seeded-skills.mjs <dir>` writes (the last seed of each name,
renames followed). On a library change (`libraries.json`, the bundle) run it against the skills live
on dev too: export each (`platform-skill-export` on the platform door, or Export in Platform →
Skills), unzip them side by side, and run
`SKILLS_DIR=<that folder> node --test test/skill-scripts.test.mjs` after `node build/build.mjs`.
Each folder is mounted at `/workspace/skills/<name>/` beside the brand default design system at
`/workspace/design/`; what a `scripts/sample-*` script writes is
handed to the others under `/workspace/in/`; every other script runs, in as many passes as its
inputs need, and each file it writes must open as its type. Without Docker the scripts that drive
the browser are skipped and named. A script this breaks breaks for every office.

## Measured

A run above `CODE_RUNNER_SLOT_MEMORY_MIB` (768 MiB) ends in an error and its slot restarts. For more runs add replicas,
not slots.

## The libraries

### Typst

- **Licences.** Everything is permissive except `cetz`, LGPL-3.0-or-later, shipped unmodified as Typst
  source; the build admits it only because its entry carries `license_note`.

### Adding a library

A library is admitted only when it passes all five checks of the design doc, each in the PR that adds it:

1. **Licence**: MIT, ISC, Apache-2.0, BSD or 0BSD (a dual MIT-or-GPL package taken under MIT, with
   `license_note`). The build compares the manifest's licence with the installed package's.
2. **Maintained**: a release in the last two years, or a reason in the PR why an older one is fine.
3. **Pure JavaScript or WebAssembly**, no native add-on, and no code generated from strings.
4. **Works in the isolate**: a case in `test/libraries.test.mjs` that imports it by name inside a run
   and makes or reads its file type. The suite fails when the manifest and the cases differ.
5. **Size**: the bundled module stays under 4 MiB (`SIZE_BUDGET_BYTES` in `build/build.mjs`; the build
   prints each size), and the repository's vulnerability scan passes.

Then: pin the exact version in `package.json` (`bun add -d <name>@<version> --exact`), add its entry
to `libraries.json` with the same version, commit `bun.lock`, and run `task runner:test`. The backend
refuses a scoped specifier, so a scoped package gets a `name` without `/` and its npm name as
`package`; with `import` set to the npm name, the runner rewrites that import to `name` before the
run. `entry` names a local module to bundle instead of the package itself.
