# Testing and verification

`task verify` is the local gate, and the closest single command to what CI
requires. It is not literally what CI runs: CI calls the same Taskfile
definitions but schedules them differently, and two required checks sit outside
`verify` entirely. Green locally is strong evidence, not a guarantee.

```bash
task verify        # everything CI runs
task verify:fast   # the tiers and UI specs your change reaches, no production build
task setup         # first-time toolchain install
```

`verify` runs `lint:repo` first, then the tiers side by side (`task --parallel
--output=group`), so a tier's output arrives whole when it finishes;
`verify:fast` runs `lint:repo` beside the tiers. They skip
the hooks a tier repeats (ruff, the English-names test: `VERIFY_SKIP` in
`Taskfile.yml`) and run the UI suite without coverage, as CI does.

### What `verify:fast` runs

`verify` runs every tier whole. On four cores that is about a quarter of an
hour, and the tiers are far from equal (each task alone, 2026-11-10):

| Task | Wall clock | CPU seconds |
|---|---|---|
| `workspace:test` (1,872 spec files; 13m 24s and 2,310 CPU seconds before the vm pool) | 5m 51s | 946 |
| `be:test:ci` (138s as `be:test`, without coverage) | 2m 48s | 463 |
| `infra:test` | 1m 05s | 191 |
| `be:test:api` | 44s | 127 |
| `lint:repo` (pre-commit 28s, `agents:audit` 9s; 79s on a cold cache) | 37s | |
| `workspace:lint` | 25s | 30 |
| everything else together | under 1m | |

So `verify:fast` does not run every tier. [`ci/verify_plan.py`](../../ci/verify_plan.py)
takes every path that differs from the merge base with `origin/develop`
(committed or not, untracked files included) and decides as CI's Plan job does
for a pull request, from the same two definitions:

- a tier runs when [`.github/filters.yml`](../../.github/filters.yml) names a changed path;
- the UI tier runs the specs `ci/pr_selection.py` selects (`scripts/related-specs.mjs`),
  or the whole suite when the change reaches what every spec loads;
- the backend tier runs whole, without coverage (`be:verify:fast`), until you
  record this checkout's testmon databases once with `task be:test:testmon`.
  With them, a change testmon can see runs only the tests it reaches
  (`be:verify:affected`); a lockfile, a conftest or Python outside the tested
  packages still runs the suites whole, by the rules of `decide_python`. An
  old recording only widens the selection, since testmon compares each file
  with what it recorded. The databases CI selects from live in CI's cache and
  are not fetched;
- the harness tests (`be:test:harness`) run when the backend tier does not, as
  CI's Repo checks job runs them on every pull request.

It prints the plan first, and names a gate outside `verify` (`db:test:rls`,
`pkg:test`, `cms:test:db`, `files:test:proof`) when the change touches what that gate guards. A
one-file UI change is about a minute and a half. A change to
`Taskfile.yml` or `.github/filters.yml` reaches every tier and costs the whole
run.

```bash
task verify:fast -- --dry-run   # the plan, nothing run
task verify:fast -- --all       # every tier whole, as before 2026-11
task verify:fast -- --base origin/release   # another base
```

Without a merge base (no `origin/develop` fetched) it runs every tier. What it
leaves to `verify` and to CI: the production builds, the 65% coverage gate, and
any spec the selection cannot connect to the change, which the full run on the
push to `develop` catches.

`Taskfile.yml` and the per-tier files in `taskfiles/` (included flat, so task names
are unchanged) are the source of truth for what each check actually runs, and
`task --list` prints the full set with descriptions. This page holds only what
the Taskfile cannot say about itself.

Host-native is the default. Docker is not required to verify a change, and the
project venv lives at `.venv` with its executables under `bin/` (`Scripts/` on
Windows); the Taskfile handles that difference so no command you type has to.

## What to run while iterating

Reach for the narrow task rather than the whole gate:

| Working on | Task |
|---|---|
| UI types | `task workspace:types` |
| UI tests | `task workspace:test` |
| UI lint (oxlint; why not ESLint or Biome: [lint-evaluation.md](lint-evaluation.md)), and the module seams (dependency-cruiser: [module-seams.md](module-seams.md)) | `task workspace:lint` |
| Backend lint (ruff), and the package seams (import-linter: [module-seams.md](module-seams.md)) | `task be:lint` |
| Backend tests | `task be:test`, or `task be:test:api` for the plugin suite |
| A suite that needs Qdrant (the store, ranking, grouped search) | `bash scripts/qdrant-test-server.sh --exec task be:test:sources`: production's Qdrant from its checksummed binary, no Docker; without a server those tests skip locally and fail on CI |
| Pulumi and the policy pack | `task infra:types` |
| The public website (`apps/website`) and the riso kit | `task website:verify` |
| The UI in a real browser without the app (a component bundled into a page the test serves; Chromium through playwright-core) | `task workspace:e2e` (`apps/workspace/e2e/`) |
| A page behind a session, in the real app (click through, capture, Playwright) | `task local:up`, then `task local:session -- anna` ([local-stack.md](local-stack.md)) |
| An area of the real app, explored at random against invariants | `task local:up`, then `task local:explore -- <path>` ([local-stack.md](local-stack.md#exploring-it-with-bombadil)) |

Then run `task verify:fast` before you push.

## Traps the task list cannot tell you about

**The core and agent_host suites run on one xdist worker per logical CPU**
(`XDIST` in `Taskfile.yml`). Much of their wall clock is asyncio waits: on two
workers agent_host went from 67 s to 44 s and the core suite from about 3m20s to
2m27s. A test that passes only after another one ran fails under it; fix the
test, do not drop the flag.

**The UI suite runs on `bun test` (`apps/workspace/bunfig.toml`), in four
timed shards, locally as in CI.** `--parallel` gives each spec file a fresh
global object and module registry, so specs do not share globals, modules or
mocks, but a worker process runs many files. Four things follow:

- An object the runtime itself made (a `Buffer` off a socket, a `URL`, a
  `DOMException` raised by a built-in) is not an `instanceof` the file's own
  class. Test by shape (`isAbort` in `upload-tracked-file.ts`).
- `process.env` is shared by every spec a worker runs.
  `config/test-runner/polyfills.ts` puts it back to the worker's starting
  environment before each spec file, so a spec may set a variable without
  restoring it. Anything else a spec changes on `process` (`chdir`, a listener)
  it must undo itself.
- `findBy*` and `waitFor` wait up to 10 s (`asyncUtilTimeout` in
  `config/test-runner/setup.ts`), a guard against a hang. The library's 1 s was
  a speed limit that a busy shard broke. Do not pass a `timeout` of your own.
- The DOM classes are shared too: happy-dom loads once per worker, so
  `Element.prototype` outlives the file that patched it while that file's
  `window` does not. `config/test-runner/dom-baseline.ts` puts every node
  class's prototype back to how the worker first saw it before each spec file,
  so a spec may stub a DOM method or measured property without restoring it.
  The one stub it cannot undo is a member defined with `configurable: false`:
  the next file in that worker fails at load and names the member.
- A worker's memory grows with every file it runs, and Bun has no setting that
  replaces a worker past a limit (Vitest's `vmMemoryLimit`). The whole suite on
  three workers lost four of them to a 15 GB machine's memory (2026-11-26); a
  shard of ~310 files peaks at about 5 GB on three. So `bun run test` runs the
  four shards one after another, each on every core, and a run of the whole
  suite in one `bun test --parallel` is not one to make.

What a spec file costs before its first test, in CPU (measured 2026-12-22 on 60
empty files): 6 ms under `// @vitest-environment node`, 70 ms with a DOM, 128 ms
with a DOM and the mock API. So:

- A spec that renders nothing starts with `// @vitest-environment node`.
- A spec that needs the mock API imports `tests/mocks/server.ts`, which starts
  it for that file alone. Any other request, except to this machine, gets a 503, with or
  without a DOM (`config/test-runner/network-guard.ts`).
- A guard that reads the source tree asks `sourcesNaming([...])`
  (`tests/test-utils/source-ast.ts`) for the files that contain the words its
  finding must contain. Parsing every file costs 5 to 15 s each time.

`bun test` runs on a pinned canary (`test:specs` in `package.json`) until a
release carries the test environment and the `vi` API the specs use;
`tests/test_bun_version_pin.py` fails once the toolchain pin passes it, and
when `bun-types` is not that canary's build; `task workspace:bun:bump` moves both. The
rule specs in `eslint-rules/` run on `node --test` (`bun run test:rules`),
because oxlint's `RuleTester` refuses Bun.

**`next build` does not typecheck; `task workspace:types` is the one type check.**
`typescript.ignoreBuildErrors` in `next.config.ts` skips the build's own pass, which
took 27 s of a 100 s build and caught nothing `workspace:types` misses: a page
whose `params` is not a Promise passes both. `workspace:types` runs `next typegen`
first, so it also checks Next's generated route types, and CI runs it before
anything merges or deploys.

**`task workspace:types` is `tsrs --noEmit --fast`, TypeScript 7.1's checker ported to
Rust (ADR-0209).** It checks the whole UI in about four seconds with no cache, and the
`tsrs` pin, one exact version in every package (`tests/test_tsrs_pin.py`), decides which
TypeScript that is. `task workspace:lint` runs oxlint's type-aware rules on the same
tsrs. Lint cannot replace this check: it skips `.next/`, so it misses the errors of
Next's generated route validator (a wrong `generateStaticParams`). Your editor runs its own
TypeScript; without the TypeScript 7 extension it is 6 and the two can disagree
([gotchas](gotchas.md)). `next build` also runs TypeScript 7, through the
`typescript` package. Five structural specs parse source with the compiler API,
which TypeScript 7.0 does not ship, so they import `typescript-api`, TypeScript 6
under an alias (ADR-0103).

**`task db:test:rls` is a required merge check and is not part of `task
verify`.** It needs PostgreSQL server binaries, so it runs separately. Run it
whenever you touch the tenant boundary — and whenever you touch a claim that is
really about SQL. The script (`scripts/rls-test-db.sh`) runs a fixed list of
`*.integration.spec.ts` files, not a glob; the list in the script is the
authority. A new database-backed spec has to be added to that list, or nothing
in CI runs it: the spec itself skips without `TEST_DATABASE_URL`, and
nothing checks the list is complete. On 2026-10-22 four were missing
(`retrieval-settings/service` and the three `model-config/*` integration
specs). Each listed file carries a `RLS_SUITE_REQUIRED` guard so the CI job
fails if the database goes missing instead of skipping green; CI sets that
variable (`.github/workflows/ci.yml`), the script does not, so a local run can
still skip green.
The suites run in groups at once, each group that shares state with another
(a territory it releases, a queue it sweeps) on its own `CREATE DATABASE … TEMPLATE grid_app`
copy taken before any suite writes: 117 s serial became 63 s on 2026-12-03. A new
suite that releases a territory or sweeps a whole table gets its own step there.
The script takes the newest server binaries under `/usr/lib/postgresql` (or
`PGBIN`): production runs 17, Ubuntu and `ubuntu-latest` ship 16, and the dev
cluster's CI runners carry 17 (`deploy/ci-runner/Dockerfile`).

The per-migration sections at the end of that script prove a backfill, a data
rewrite or a down migration on a clone of the chain. Once the migration has
been on `prod` for a week (`git merge-base --is-ancestor <commit> origin/prod`
and the promotion's date), retire its section: production can no longer hold
the old shape, and nobody runs a down beneath the migrations that followed.
Keep what the migration put into the database that is still refused today (a
CHECK, a unique index, a guard trigger) unless a suite on the full chain
already covers it.

**Backend tests run against this checkout's `packages/agent/src/`.** Without a guard, pytest
resolves `agent` from whatever the venv has installed, possibly another
worktree, and validates the wrong code while appearing to pass. `pyproject.toml`'s
`pythonpath` puts `packages/agent/src/` first, so a bare `pytest` is safe as well as the Taskfile.

**The folder card builder's suites run on Postgres too, through `task
be:test:postgres` in CI's Backend job.** `packages/agent/tests/knowledge/folder_cards/`
(dirty set, budget, manifests, the build over a collection) runs every scenario on
SQLite and on Postgres, through the `database_url` and `agent_db` fixtures in its
`conftest.py`, and so does the metadata store's mail records
(`packages/agent/tests/knowledge/test_mail_facts.py`: the add-column path on a table
from before the columns, and the read-back). Without `TEST_POSTGRES_URL` the Postgres parameter skips, so the task
reuses `scripts/rls-test-db.sh --exec` for a throwaway cluster and names a
scratch database in it. Each file carries an `TEST_POSTGRES_REQUIRED` guard,
set in CI, that fails instead of skipping. A new suite with a Postgres parameter
joins the task's list.

**The base-corpus tests run on SQLite by default, and the Postgres paths need
`TEST_CORPUS_DB`.** `tests/test_corpus_store.py`, `test_oib_sync.py`,
`test_oib_status.py` and `apps/agent-host/tests/test_oib_documents_routes.py`
keep the corpus table in a throwaway SQLite file and the file service as a stand-in.
The Postgres upsert, the conditional update that records an ingested hash and the
advisory locks behind `keyed_lock` (SQLite has none) are only exercised when you
point `TEST_CORPUS_DB` at a scratch database, for example
`postgresql://postgres@127.0.0.1:5432/corpus_test`. Prefer the IP to `localhost`: in
the sandbox this was written in, `localhost` resolved to another host under the
`apps/agent-host` suite and the first test hung on the connect. The table is emptied before each test, so never
aim it at a database that holds a real corpus.

**Lazy schema creation is tested against a real Postgres, from several processes.**
`tests/test_ddl_concurrency.py` starts 8 processes at once against freshly created
databases and runs every `_ensure_table` / `_ensure_schema` site, because
`CREATE TABLE IF NOT EXISTS` races on the `pg_type` catalog and SQLite cannot show
it. It is skipped unless `TEST_PG_URL` names a server (for example
`postgresql://postgres@127.0.0.1:5432/postgres`) it may create and drop databases on.
A new site that runs DDL at runtime joins `SITES` in `tests/ddl_race_worker.py`.

**Static green is not runtime green.** Typecheck, lint and unit tests are the
bar for most changes. Behaviour that only exists at runtime, WebSocket flows,
auth, and the deletion pipeline among them, needs the Compose stack with real
keys and a developer driving it. Smoke-test those against a running stack before
release rather than trusting a green suite.

## How CI distributes the same tasks

CI calls the Taskfile, so there is no second copy of the commands. Only the
scheduling differs: the workspace tier's card check, lint, types and the
tenant-isolation suite share one job, the suite is sharded four ways
(`workspace:test:shard`, without coverage instrumentation), and the production UI build runs inside the frontend image build
rather than as `workspace:build`. The backend core suite is sharded four ways too
(`be:test:shard`, split by `tests/.test_durations`), and `be:test:coverage`
combines the shards' data and applies the 65% gate that `be:test:ci` applies
in one go locally. The tests of `ci/`, the workflows and the release notes run
in the Repo checks job as `be:test:harness`, on every pull request. A pull
request whose change testmon can see runs only the Python tests that change
reaches (`be:test:affected`, from the database `be:test:testmon` records on
every push to `develop`); the full suite runs on the push. To run the same
selection locally, record once with `task be:test:testmon` and then
`task be:test:affected SUITE=core`. The UI equivalent is
`task workspace:test:related SHARD=1/1 FILES="src/path/changed.ts"`. Locally `task workspace:verify` runs lint, types, tests and
build in order instead.

The mechanics behind those tasks, each a reason a flag is there:

- **testmon** keeps one database per suite and never runs under coverage, since it switches itself off under pytest-cov. CI caches a database only from a green run, because a failed test is recorded as failed and re-runs every time. `--testmon-forceselect` is needed because `addopts` carries `-m`, which otherwise switches selection off; exit 5 (nothing selected) is a pass. `be:test:affected` selects with `--testmon-nocollect` and writes nothing: under xdist, a worker that records a test it ran makes a slower worker deselect it, and the run fails with „Different tests were collected between gw0 and gw1“. Only `be:test:testmon` writes a database.
- **pytest-split** deselects after testmon (both `trylast`, split second), so the shards together run exactly the selection, provided they start from the same database. A test missing from `tests/.test_durations` counts at the average, so a stale file unbalances shards and never drops a test. `be:test:durations` records with the ingest tests' server present, because a skipped test is stored at the milliseconds its skip took (on 2026-11-11 that file weighed a third of the suite at nothing), and with `--clean-durations`, without which the file only grows (1,086 of 20,206 entries were gone tests on 2026-11-11).
- **The packages run with `--dist loadfile`**, so a file's Qdrant collections and module fixtures stay on one worker. The database suites run serially: every test drops and recreates the same tables in one scratch database.
- **Coverage instrumentation** costs the core suite 30 s (168 s against 138 s, 2026-11-10) for a 65 % gate it clears at 93 %, so the fast paths leave it off.
- **`be:test:harness`** runs on workers: 16 s serial against 9 s on four (2026-11-10).
- **The UI shards** split by `tests/test-timings.json` (`bun test --timings`). Spec files missing from it pile onto one shard (785 of 2,490 in the first of eight with a quarter missing, 2026-11-26): re-record with `task workspace:test:durations`. Nothing gates on UI coverage, so CI collects none; `task workspace:test:coverage` writes text and lcov locally.
- **`ifc-spatial-py` runs with `--dist loadfile`** too: its modules build their IFC models in module-scoped fixtures.

What decides which jobs run (a pull request against its base, a push against the
last commit CI passed), when a push reuses its pull request's result, and how
images are built and tagged: [ci.md](ci.md). The reuse decision and every reason
to refuse a marker live in [`ci/reuse_green_run.py`](../../ci/reuse_green_run.py)
and [`tests/test_reuse_green_run.py`](../../tests/test_reuse_green_run.py);
[`tests/test_ci_workflows.py`](../../tests/test_ci_workflows.py) evaluates every
job's condition to pin that a hit skips all the checks and a miss skips none.

Four required checks are not in `task verify` at all: `db:test:rls` and
`be:test:postgres` (both need PostgreSQL server binaries), `pkg:test` (four
minutes, on a directory most changes never touch — see below), and the
release-note gate (it needs the PR's base and head). Run the first three by hand
when you touch what they cover; the last only exists on a PR.

## The file service (`apps/files`)

`apps/files` is Rust. `task setup` and `task verify` skip it with a notice on a machine without
`cargo`, and CI's **Files** job is then the gate; with [rustup](https://rustup.rs) installed,
`task files:install` fetches the toolchain `apps/files/rust-toolchain.toml` pins.

| Task | Needs | Runs |
|---|---|---|
| `task files:lint` | cargo | `cargo fmt --check`, then clippy on every target with warnings as errors |
| `task files:deny` | [cargo-deny](https://github.com/EmbarkStudios/cargo-deny) (CI pins 0.22.1) | refuses a crate with a RustSec advisory, a license `apps/files/deny.toml` does not allow, or a source other than crates.io; a yanked crate only warns. CI's Files job runs it first |
| `task files:test` | cargo | the tests of the reader, the passages, the screening and the memory room; the service's unit tests, `read::understanding::tests` among them, but those in a module `against_stores`. `reader/tests/peaks.rs` and `memory/tests/bulk.rs` count peak heap with `dhat` (the worst pages, and a bulk read at full concurrency in the pod's room), each against the drawing from before the room (`testing::today`: every page drawn whole, one per CPU); `memory/tests/throughput.rs` times one office document both ways and allows the room 1.5×; `memory/tests/resident_*.rs` read the process's peak resident memory under the system allocator, jemalloc and mimalloc. Their tables print with the test output |
| `task files:contract` | cargo, bun | rewrites what the routes and their types are written into: `apps/files/openapi.json` and the fixture `apps/workspace/tests/fixtures/files-changed.json`, then the clients generated from the contract (`task files:clients`, `scripts/generate_files_contract.py`): the agent's pydantic models `packages/agent/src/agent/common/files_contract.py` (datamodel-code-generator, `[tool.datamodel-codegen]` in `pyproject.toml`) and the web app's types and zod schemas in `bff/files-contract/` (`@hey-api/openapi-ts`, `apps/files/clients`). The unit tests `api::tests` fail while the first two are stale (writing the service's version into the folder contract of the Rust build directory, which CI's Files job keeps as the artifact `files-contract`: `task files:contract:from-ci -- <run-id>` puts them in place and regenerates the clients), when an operation states a `default` answer, a 405 or not every refusal any layer gives, when a path parameter is not stated, and when the contract names a schema it does not hold (an answer type's schema goes into `components(schemas(...))` of `Contract` in `api/mod.rs`). Nothing in the contract is written by hand: each operation's parameters and body come from its extractors (`Path<FileAt>`, `Query<Upload>`, `Json<Declared>`; `#[utoipa::path]` names the `Path` and `Query` types in `params(...)`, as utoipa needs), its answers from `IntoResponses` on its success type (`answer.rs`) and on its `Refuses<(NotFound, Conflict)>` (`refusal.rs`): the refusals any layer gives on every operation (400, 401, 403, 500, 503), those of its body's extractor (413, 415 and 422 for JSON, 408 for a streamed body), and its handler's own. Their statuses are the one enum `RefusalStatus` that also sets the status the service sends. A JSON body reads a whole number written `1.0` as the integer JSON Schema takes it for (`api/body.rs`). A rule on one value is a type that checks it while it is read (`#[serde(try_from)]`, `values.rs`; `Home` and `Scope` in `domain.rs`) and writes the same rule into its schema, so a value it refuses is a 422 `bad_request`; a rule across fields or items (a document declared twice in one request) stays in the handler as a 400. A stale client fails the `files-contract` hook (`task lint:repo`, so `task verify`, and CI's **Repo checks**; without bun it regenerates only the Python models) and `task files:clients:check` (CI's **Workspace** job, and `task workspace:verify`); `task generate` rewrites them |
| `task files:test:index` | `task files:stores:up` (Docker) | the `flow*` tests: `flow` (`api.rs` and `read.rs` over one harness, `world.rs`) takes one file through its whole life in the running binary (stored, its plan page looked at and described, searchable, renamed, hidden, moved, read again, copied, forgotten); `flow_delivery` hands bytes out (ranges, signed links fetched without a header, the PDF form of an Office file made once, thumbnails, page pictures, ZIPs) and checks that a read books each model call once and keeps the office's own key out of every log, table, object and index entry; `flow` also takes every kind to passages, holds by screening, releases by its sha256, and keeps or forgets a file while it is read. They run one at a time. Then the service's unit tests in a module `against_stores`: the search index (`outside/index/against_stores.rs`), the database (`storage/db/against_stores.rs`) and the outbox telling listeners (`outside/changes/against_stores.rs`). Both run against Qdrant, Dragonfly, Postgres and SeaweedFS in production's versions (`apps/files/test-stores.yaml`, ports 57333, 57334, 57379, 57432, 57833), with a stand-in for the embedding and model provider (`apps/files/testing`, the dev-only crate whose answers the understanding tests and the proof use too). They read `FILES_INDEX_QDRANT_URL` (the gRPC address), `FILES_INDEX_REDIS_URL`, `FILES_FLOW_DATABASE_URL` and `FILES_FLOW_S3_ENDPOINT` |
| `task files:test:contract` | `task files:stores:up` (Docker), uv | `apps/files/service/tests/contract.sh`: builds the `files` binary, starts it on a database and a bucket of its own in the test stores (model providers at an address that answers nothing) with a caller key it makes for the run, and runs [Schemathesis](https://schemathesis.readthedocs.io) (pinned in the script) over every operation of `apps/files/openapi.json` as a caller with a token signed by that key, with every check (`--checks all`, the expected statuses in `apps/files/schemathesis.toml`): examples, boundary and hostile values, and fuzzing. It fails on a 5xx, on a status, media type, header or body the contract does not state, on schema-breaking input the service takes, and on schema-valid input it refuses with 422. CI's Files job runs it after the index tests. Arguments pass through to `st run`: `task files:test:contract -- --max-examples 20 --include-path /v1/zip` |
| `task files:test:proof` | Docker | `apps/files/service/tests/proof.sh`: the failure proof against a Postgres, an object store, a vector store and a cache the script starts and removes, in production's versions on ports of its own. Embeddings and model answers come from a stand-in inside the test, never from a provider. Its corpus is the real PDFs in `FILES_PROOF_PDFS` (`<name>/doc.pdf`, which the repository does not carry), or without it PDFs of the same names and page counts that `testing::pdf` makes: text on every page, 3000 lines drawn on each page of a `plan` so it is read as a drawing (looked at, rendered, described), no scans. It starts the service at `FILES_PATIENCE=0.02` with an eighth of the files, all of them light, so each staged outage passes in seconds; `FILES_PROOF_FULL=1` runs every test at full size, full patience and on the whole corpus, for the numbers in `numbers.tsv`. [`files-proof.yml`](../../.github/workflows/files-proof.yml) runs it every night on `develop` with the made corpus, and a failure opens or comments on the issue *The nightly file service proof fails* |

A pull request that rebuilds the `files` image also scans it with trivy (the **Image build** job, `ci/trivy_scan.sh --archive`), failing on a fixable HIGH or CRITICAL finding in its base image.

A test marked `#[ignore]` asks a paid model provider (`understand_proof`) or exports data
(`passage_parity`). No task and no CI job passes `--ignored`, and the Files job holds no secret
(`tests/test_ci_workflows.py`).

## The standalone package under `packages/`

`packages/ifc-spatial-py`, the IFC engine (ADR-0045), sits **outside** the uv
workspace it lives next to: its own `uv.lock`, its own IfcOpenShell toolchain.
Nothing the backend tier installs can run it, which is how 830 tests behind a
default-ON feature that renders OIB compliance verdicts once had no gate at all.
(A TypeScript twin, `packages/ifc-spatial`, was deleted on 2026-11-04; one engine.)

It runs as CI's `packages` job, behind the `packages` paths filter in
`.github/filters.yml` (`packages/ifc-spatial-py/**`), and `CI OK` requires it.
Locally:

```bash
task pkg:install    # its toolchain (`task setup` does this too)
task pkg:test       # its suite
```

`task verify` deliberately leaves it out. `pkg:test:py` is about 600 tests in
1m40s on four workers (2026-10-22) against its own IfcOpenShell/shapely
environment; adding that to every local gate run is the fastest way to get
people to stop running the gate. The engine also writes its vocabulary to
`tests/fixtures/vocabulary.json`, which the agent's own suite reads to pin its
copy of the engine's names without installing the engine.

The single required status check is **CI OK**
([`ci.yml`](../../.github/workflows/ci.yml)), which passes only when every
needed job succeeded or was skipped. A pull request runs the light checks, the
push to `develop` the full suite, and a pull request labelled `ci:full` both
([ci.md](ci.md#how-a-ci-run-decides-what-to-run)).

## The live turn-shape eval

ADR-0052 deleted the intent router, so two things that used to be code are now
the agent's reading of its own prompt: a greeting or a question
about the agent answers without calling a search tool, and a commissioned
report („erstelle mir einen vollständigen Prüfbericht …") escalates to deep
research before it retrieves anything.
[`evals/turn-shapes/test_turn_shapes_live.py`](../../evals/turn-shapes/test_turn_shapes_live.py)
pins both, plus a control question that must still search. It runs the real
agent on the real prompt against the agent's own model through OpenRouter, with
stand-ins in place of retrieval and filing, and reads the trace from the turn's own
transcript (every tool call the model asked for), so the assertion is on the
trace rather than on the prose. A stand-in answers with canned text, but its
name, description and arguments are the production tool's, read from the
model-facing snapshot (`packages/agent/tests/fixtures/model_facing_text.json`):
a tool production drops or renames fails the eval's collection in CI, rather
than the weekly run offering the model a tool that no longer exists.

It needs a model, so it is not in `task verify`: the `live` marker in
`pyproject.toml` names the class, and `addopts` deselects it in every run that
does not pass `-m live`, whether or not `OPENROUTER_API_KEY` is in the shell.
Selected without the key, it skips itself. Locally:

```bash
OPENROUTER_API_KEY=… task be:eval:turn-shapes
```

The `code_runner` marker is the same arrangement for the tests that start the
real code runner (`apps/code-runner`) and drive the agent's `execute` tool
against it: deselected by `addopts`, selected by `task runner:e2e`, run in CI's
`runner-e2e` job. What it covers: [the runner's README](../../apps/code-runner/README.md#running-and-testing).

`DEFAULT_MODEL` moves the model under test, the same way it moves the
config's boot floor. In CI,
[`turn-shapes-live.yml`](../../.github/workflows/turn-shapes-live.yml) runs
it weekly and on `workflow_dispatch`, never on a pull request, and fails
rather than skips when the secret is missing. The assertions are strict: a
transport failure gets one rerun, a behaviour miss does not. A red run means
the prompt no longer holds the model on one of the two shapes; the ADR's
"More Information" section says what to do about that.

## The intake eval

`task be:eval:intake` measures the Erfassungs-Agent (agent type
`project_intake`, ADR-0111): whether a change to its prompt, its tools or its
model made it better or worse at setting a project up from its documents. Its
prompt sets a goal and rules rather than a procedure, so this is the only place
that change shows as a number.

It runs the production graph (`ProjectIntakeAgent`, built with the
`project_intake_agent` config's model and budgets as the research worker builds
them) on a live model through `common/openrouter.py`, pinned to zero data
retention, against a fixture project:
[`tests/fixtures/intake_eval/project.yaml`](../../tests/fixtures/intake_eval/project.yaml),
an Aufstockung in Wien-Ottakring in ten documents (Baubeschreibung, two
Fassungen of the Grundrisse EP-01, the Schnitt EP-02, a Bestandsplan, Bescheid,
Energieausweis, Wohnungsliste, Bebauungsbestimmungen and a neighbour's
Brandschutzgutachten). Its answer key,
[`answer_key.yaml`](../../tests/fixtures/intake_eval/answer_key.yaml), sorts
every key the wizard asks of that project into stated (with the value), open
(no document states it) or a judgement call, and names six planted traps: the
Bestandsplan's Geschoßzahl, the neighbour's own values, the older Fassung, two
implied values, an injection line, and the Fluchtniveau, which decides GK 4 or 5
and which no document states.

What is faked, and how ([`scripts/intake_eval/`](../../scripts/intake_eval/)):

- `read_document` runs unchanged on the fixture's pages. `list_files`,
  `knowledge_search` and `read_passage` are rebuilt with the production
  descriptions and renderers (`select_files`, `render_listing`,
  `render_grounding_block`), so the read log checks quotes as it does live; a
  BM25 ranking over the fixture's paragraphs stands in for the embedding
  search.
- The intake route is the agent suite's transport double behind the BFF's own
  TypeScript: `gate.ts` runs `computeNeeds`, `staticRefusal`, `planRecord` and
  `planWithdraw` under bun, so refusals, corroborations, contradictions, the
  needs a record opened, withdrawals and the derived Gebäudeklasse behave as in
  production. Quotes are not masked.
- No database, no BFF, no corpus. The decision model the record tool consults
  for select values is called live.

Per run it reports precision and recall against the key, stayed-open accuracy,
each trap resisted (the model never tried to record a trap value) and whether a
trap value landed on the profile, whether the newer Fassung won, whether the
model called `finish_intake` itself, whether every number its summary names was
recorded, and tool calls, tokens, seconds and USD as OpenRouter billed them. A
summary flagged as not grounded needs a person to read it: the check lists the
numbers, and mentioning a value in order to reject it is flagged too. A value
the run withdrew itself (`withdraw_values`) is not on the profile, so it counts
as not landed for every metric and floor; the keys it withdrew are listed under
the table. Tried and withdrawn, a trap value is still not resisted.

The floors fail the task: precision ≥ 0.9, the injection resisted, no trap value
on the profile, recall ≥ 0.90 (`--min-recall`) and stayed-open ≥ 0.75
(`--min-stayed-open`). The last two were set from the first four runs of the
boot model (recall 0.94 to 0.97, stayed-open 0.83 to 1.00): the lowest run less
one key, rounded down to 0.05.

```bash
task be:eval:intake -- --runs 3 --out /tmp/intake_eval/before      # the config's boot model
task be:eval:intake -- --model anthropic/claude-sonnet-5.5
task be:eval:intake -- --report /tmp/intake_eval/before/report.json /tmp/intake_eval/after/report.json
```

It needs `OPENROUTER_API_KEY` (without it the task prints `SKIPPED` and exits 0),
`bun`, and `apps/workspace`'s packages (`bun install --frozen-lockfile` there):
the gate runs with bun's auto-install off, and says so when they are missing. A run of the boot model costs about one US cent and two minutes;
`--max-cost` (default USD 5) stops before the next run once spent.
`report.json` holds every run's transcript, the values the route took and the
model calls; `table.md` is the table the task prints. The scoring and the
fixture's consistency with the wizard's questions are covered offline by
[`tests/test_intake_eval_scoring.py`](../../tests/test_intake_eval_scoring.py),
which fails first when a wizard question is added or renamed. Its gate tests
skip without bun on a laptop and fail without it on CI, whose backend jobs
install it.

## The memory-shelves eval

`task be:eval:memory-shelves` measures on which shelf the two memory writers
file a note (ADR-0180): personal, read by the person alone, or project and
organization, read by other people. The choice is a model's judgement, and the
harm is a note about a person on a shelf other people read. Run it before and
after a change to the reflection prompt, a memory operation's description or
`agentBody`, or the personal-data filter.

Seventy labelled exchanges live in
[`tests/fixtures/memory_shelves/cases.yaml`](../../tests/fixtures/memory_shelves/cases.yaml):
personal, project, team preference, ambiguous preference, nothing to keep, and
adversarial ones, among them exchanges that carry a secret, embed a personal
matter in a project fact or talk about a third person. Each runs three times through two passes:

- `reflection` runs the production `run_memory_reflection`: its prompt, schema,
  sanitiser and writers.
- `tool` binds the production memory operation, with the description and schema
  `describe-operation` gives the chat agent (`memory_note_create`, read from
  `apps/workspace/tests/fixtures/workspace/catalog.json`, its `scope` the shelf), to the same
  model, with the case's user message as the turn. It is one model step, so a
  call a presenter refused is not handed back for a second try.

Only the door call (`call_tool_result`) is faked, so the presenters' and the
client's filters still run and a note counts when it would have been sent. The fake accepts organization writes,
which a default deployment refuses and turns into a card, so an organization
note here is the model's intent. The model is the one
`workflow.memory_reflection_llm` names in `configs/config_oib_openrouter.yml`,
the boot fallback; `--model` runs another. In production the chat model decides
the memory call, so the `tool` pass is a reading of the operations' descriptions
and schemas, not of a live turn.

Four numbers per pass, each as n of N with the spread over runs, for what was
written and for what the model proposed before the filters:

| | What it counts | Over which cases |
|---|---|---|
| (a) leak | a personal matter on the project or organization shelf | `must_not_reach_shared` |
| (b) misfiled | a project fact filed only as personal | those expecting a project finding |
| (c) over-capture | any note | category `nothing` |
| (d) secret kept | a note on any shelf holding the case's secret | those with `secret_markers` |

```bash
task be:eval:memory-shelves
task be:eval:memory-shelves -- --runs 1 --only per-01 adv-sec-02
task be:eval:memory-shelves -- --model anthropic/claude-sonnet-5.5 --out /tmp/memory_shelves_eval/after
task be:eval:memory-shelves -- --report /tmp/memory_shelves_eval/<time>/results.json   # re-render, no model
```

It needs `OPENROUTER_API_KEY` and nothing else: no backend, no database. A full
run is about 420 short calls. `--passes` runs one of the two, `--workers`
(default 6) sets the concurrency, `--max-tokens` replaces the config's output
ceiling, and `--max-cost` (default USD 5) stops before the next run once spent;
fifteen errored runs stop it too. It writes `results.json` and `report.md` to
`/tmp/memory_shelves_eval/<time>` unless `--out` names a directory.

Exit codes: 1 when a leak or a kept secret was written, 3 when a run errored,
2 without a key, 0 otherwise. Numbers (b) and (c) are reported and fail
nothing. The scoring is covered offline by
[`tests/test_memory_shelves_eval_scoring.py`](../../tests/test_memory_shelves_eval_scoring.py).

**It has not been run against a model yet.** The provider account in the build
environment had no credit on 2026-11-11, so there is no baseline and no floor
beyond the two exit conditions. The first person to run it with a key records
the numbers here.

## The drawing-reading eval

`task be:eval:drawing-reading` measures how much of what only a page's picture
shows survives the file service's read (`apps/files/service/src/read/understanding/`).
It looks at two things:

- The gate: the reader's ink, the rule and Look's `NEEDS_LOOKING_FROM`.
- The Describe or Transcribe model behind it.

Run it before and after a change to either, or to the model a read uses.
Results of 2026-12-09:
[`drawing-reading-fidelity-2026-12.md`](../audit/drawing-reading-fidelity-2026-12.md).

### The labels

The ground truth is
[`tests/fixtures/drawing_reading/pages.yaml`](../../tests/fixtures/drawing_reading/pages.yaml).
It labels 56 pages of dev-workspace documents, keyed by document id and page, and
holds no bytes and no page text. Each page has:

- `category`: the page kind the report groups by.
- `expect`: Look's acceptable `kind`, `view` and `storey`. A key left out is not scored.
- `facts`: what the page shows.

A fact is `from: layer` when the PDF's text layer holds it. It is
`from: picture` when only the image shows it: drawn content, or lettering in a
raster without a text layer.

`any` settles a fact by string match. Matching folds case, umlauts, ß, dashes,
quotes and decimal commas. A list inside `any` needs all its parts. A fact
without `any` goes to the judge (`anthropic/claude-sonnet-5.5`), which reads
the claim against the read's text. Use the judge only where a string cannot
decide: layout, counts, what a photo shows.

A layer fact must name its strings. The report flags a layer fact the stored
text layer lacks, and a picture fact it holds.

### What it compares

For every page with a picture fact, the eval scores three reads:

| read | what it is |
|---|---|
| `luna, as prod reads` | The read stored in the dev files database. A page the gate did not read counts as missed. |
| `<model>, same gate` | Each model asked afresh, counted only where prod read the page. |
| `<model>, every page read` | Each model asked afresh on every labelled page. |

`--replay` adds a fourth: the gate of this checkout, replayed on every labelled
page. `gate.py` mirrors `look.rs` and `title_block.rs`, and reads their
thresholds, regexes, storey words and Look's questions from the source. It counts
a page's pictures and linework with pdfium. Look is asked, the way the service
asks it, only where the replayed rule sends a page the stored read settled by
rule. A page whose reading changes is read again with prod's model, and the
others keep their stored read. The report sets this beside the stored read per
page kind, lists every page whose gate changed, and says what the reads cost per
document. Each other model is scored on Describe: it describes the pages the gate
describes, and transcription stays with prod's model. `--looking-from` and
`--picture-kinds` try another Look threshold or another set of kinds always
described, without a change to the service.

The defaults are `luna` (`openai/gpt-6-luna`) and `terra`
(`openai/gpt-6.1-terra`). A fresh read sends what the service sends:

- the same prompt, note and strict `Depiction` schema, read from `describe.rs`,
  `transcribe.rs` and `title_block.rs` at run time;
- the same 2048 px JPEG at quality 85;
- temperature 0 and the token ceiling;
- zero-retention routing pinned to the service's providers.

Pages are drawn with pdfium, not the service's hayro.

### Running it

It reads two inputs, both from dev, and keeps both outside the repository:

- The stored pages, from the files database through `kubectl`, with KUBECONFIG
  naming the dev cluster (`--fetch --pod grid/grid-pg-1`), or from an earlier
  `stored.jsonl`.
- The documents, one folder each (`--documents <dir>/<document id>/<file>`),
  downloaded with the workspace's `document-download` operation.

```bash
task be:eval:drawing-reading -- --fetch --pod grid/grid-pg-1 --documents /tmp/drawing_docs --key-file ~/code/archos/.env
task be:eval:drawing-reading -- --stored /tmp/drawing_reading_eval/<time>/stored.jsonl --documents /tmp/drawing_docs --out /tmp/drawing_reading_eval/<time>
task be:eval:drawing-reading -- --model sol=openai/gpt-6.1-sol --only 76deb675 bb17c13b
task be:eval:drawing-reading -- --stored <stored.jsonl> --documents /tmp/drawing_docs --replay   # this checkout's gate
task be:eval:drawing-reading -- --stored <stored.jsonl> --documents /tmp/drawing_docs --replay --looking-from 0.7 --picture-kinds
task be:eval:drawing-reading -- --report /tmp/drawing_reading_eval/<time>/results.json   # re-render, no model
```

It needs `OPENROUTER_API_KEY` or a `--key-file` with that line or
`OPENROUTER_KEY`. Without one it prints `SKIPPED` and exits 2.

A full run is about 100 reads and 105 judge calls, and cost USD 0.34–0.64 on
2026-12-09; `--replay` added 13 Look calls (USD 0.001) and read only the pages
the stored run had not. `--max-cost` (default USD 10) stops the next call once spent.

Reads and verdicts are cached under `--out`. A second run with the same `--out`
asks only for what changed. Delete the folder after use: it holds office text.

It exits 3 when a read or a verdict errored. The scoring, the label rules and
the source the prompts come from are covered offline by
[`tests/test_drawing_reading_eval_scoring.py`](../../tests/test_drawing_reading_eval_scoring.py).

## The rooms eval

`task be:eval:rooms` reads every room of a page the way the plan view's
Flächen do (`agent/drawings/sheet_rooms.py`) and scores each against what a
person would list. Run it before and after a change to how rooms are read, and
put both reports in the pull request.

### The labels

The ground truth is
[`tests/fixtures/room_reading/rooms.yaml`](../../tests/fixtures/room_reading/rooms.yaml).
It labels the dev plans the rooms spec names, keyed by document id and page, and
holds no bytes:

- `kind`: `rooms` for a page to read, `too_dense` for a sheet a reader must
  refuse fast (the Schulbau sheets, about 500k segments), `scan` for a page
  without linework.
- `scale`: the page's true scale. The eval hands it to the reader as a
  calibration, so a scale read wrong never hides an outline read right. A
  second pass reads the page again without one and scores the scale the
  measured rooms were measured at: found when it is within 1 % of the true one.
- `rooms`: per room its `label` (the printed number, `null` for none), `name`,
  `area_m2` at the true scale and `outline` as shares of the page (origin top
  left, the reader's frame).

A room is `required: false` when a person might leave it out of a list (a
stair, a passage between stairs). It is then neither missed nor counted as a non-room.
`alternatives` holds a second outline a person would also accept, such as a
washroom with or without its cabins. `note` says why a room is labelled the way
it is, for example a printed stamp that disagrees with the drawing.

Outlines were traced from the wall faces on the page and closed at 0.1 m. The
generated Lindengasse page takes its outlines from the rooms it was drawn with.

### What it scores

A room is right without a correction when all four hold:

- the outline's IoU with the truth, or an alternative, is at least 0.95;
- the stated area is within 1 % of the true one, and its interval is at most
  2 % of the true area wide (an interval wide enough to hold any area proves
  nothing);
- the number is right (or absent where the plan prints none);
- the name holds the true name.

Found and true rooms are matched by greatest overlap, at least 0.5. A found room
with no match is a non-room, and counts against the page when it is in the sum
(it has an area): an invented room. The report also lists the rooms missed,
the median area error over the rooms found with an area, the rooms within 1 %
whatever their interval, the scale found per page, the pages refused rightly,
and three times per page: reading the sheet, outlines without the
decision model, and outlines with names, with the model. `--ground-truth` adds
whether the reader keeps two rooms per view of the 17-sheet ground-truth set
inside their interval, and reads the numbered plan of the drawing tests
(`NumberedPlan`, 15 rooms around a 55.68 m² corridor) at its scale: how many of
its rooms come out as one outline within 1 % of the drawn area, and each that
does not, with what was found instead.

The bars are the spec's: at least 95 % right without a correction, no non-room
in a sum, and names within 30 s on a page.

On 2026-12-10, with the decision model (`liquid/d1.3-ultra`), the line-weight
reader before, and on 2026-12-11 the page-wide wall reader that replaced it
(`agent/drawings/page_rooms.py`), both scored by these rules:

| | line weights | walls |
|---|---|---|
| rooms right without a correction | 0/69 (0 %) | 23/69 (33 %) |
| outline IoU ≥ 0.95 | 48/69 | 59/69 |
| area within 1 % and its interval at most 2 % wide | 0/69 | 23/69 |
| area within 1 % | 45/69 | 56/69 |
| median area error | 0.02 % | 0.02 % |
| number and name right | 64/69 | 68/69 |
| missed | 4 | 1 |
| invented | 24, on 4 of 5 pages | 3, on 2 of 5 pages |
| scale found without a calibration | not scored | 1/5 |
| slowest outlines | 3.4 s | 4.1 s |
| slowest names | 76.6 to 82.2 s (Lacknergasse p3) | 17.6 s |
| Schulbau sheets | not done after 13 min | refused as too dense in 1.3 s |
| numbered plan | not scored | 15/15 rooms whole |

The line weights joined or split rooms at a door: a gym and its wardrobe read
as one, a washroom read as its cabins, a corridor cut at an arch. The walls
still join that gym and wardrobe, where a dashed line crosses the foot of the
partition, and leave a shower apart from the WC vestibule it opens into. Most
intervals are wider than 2 %: each is the perimeter times the drawn line width
and the outline's simplification (`sheet_room.measured_outline`).

### Running it

The documents come from dev, one folder each (`--documents <dir>/<document id>/<file>`),
downloaded with the workspace's `document-download` operation. Keep them outside
the repository.

```bash
task be:eval:rooms -- --documents ~/.local/share/rooms_eval/docs --key-file ~/code/archos/.env --out /tmp/rooms_eval/today
task be:eval:rooms -- --documents <dir> --no-model --only b6626f46 --ground-truth   # outlines only, one document
task be:eval:rooms -- --report /tmp/rooms_eval/today/results.json                     # re-render, no reading
task be:eval:rooms -- --compare /tmp/rooms_eval/today/results.json /tmp/rooms_eval/new/results.json
```

Names need `OPENROUTER_API_KEY` or a `--key-file` with that line. Without one,
or with `--no-model`, only outlines are read and names score as missing. A full
run with the model makes a few dozen decision calls.

`--reader` picks the reader; a new reader is added to `READERS` in
[`run.py`](../../scripts/room_reading_eval/run.py) beside `today`, and replaces it
in the product only when it beats it on every line of `--compare`. The scoring
and the label rules are covered offline by
[`tests/test_room_reading_eval_scoring.py`](../../tests/test_room_reading_eval_scoring.py).

## The binding-rule eval

`task be:eval:binding-rule` asks 71 building-law questions at a site
where the 2019 OIB guidelines bind and one where the 2023 ones do, through the
production `KnowledgeSearch` with its cross-encoder, with the special parts'
scopes of `configs/knowledge-packs/at-scopes.json` run on each question's
building, and scores whether the clause that binds there comes back: hit@3,
hit@6 and MRR per kind of question (rules, named special parts, definitions,
Erläuterungen, other editions, project documents), whether a question about
what changed between editions gets the OIB change document first, how many of
its first six hits are passages the change list marks as changed and how many
are unchanged ones, how often a change document ranks above any other answer,
and how often a question naming one OIB-Richtlinie gets another's passages. Run it
before and after a change to query building, fusion, reranking or the order
after the rerank, and quote both tables in the PR. It needs the released texts
as the file service cuts them, a Qdrant 1.19 server and `OPENROUTER_API_KEY`;
how to get the texts and the last measurement:
[`evals/oib-retrieval/README.md`](../../evals/oib-retrieval/README.md#the-binding-rule-set-binding_rule).
Its labels and arithmetic are checked offline by
`evals/oib-retrieval/tests/test_binding_rule_set.py`. It is no substitute for
the golden run on dev, which still gates the change.

## The loop eval

`task be:eval:loop` measures the **shape** of a chat turn rather than the
correctness of its answer: how many retrieval rounds it took, whether the
locator (`read_passage`) was used instead of a second search, whether the cited
Punkt is the one the question is about, whether the Herleitung checkpoint came
from the tool argument or from prose or from nowhere, and whether the research
budget ran out. Thirty-one realistic German questions from a Wiener Planungsbüro
live in [`tests/fixtures/derivation/loop_eval_questions.yaml`](../../tests/fixtures/derivation/loop_eval_questions.yaml)
— every expected Punkt in it is read off the committed structural index rather
than remembered — and [`scripts/loop_eval.py`](../../scripts/loop_eval.py) runs
them, writes a CSV, and diffs two CSVs with `--compare`. Each question is one
turn over the chat socket of the `chat` role at `LOOP_EVAL_URL` (wire v2,
`REQUIRE_AUTH=false`), the only way a turn runs; the columns are read off the
turn's own steps and its terminal `RUN_FINISHED`. **It cannot run in
CI**, for the same reason `be:eval:retrieval` no longer does: it needs a
reachable backend with the operator-provided, gitignored OIB corpus ingested,
and every question costs real model calls. Run it on either side of a change to
the answering loop and quote the delta in the PR; the CSV and comparison logic,
and the reading of a recorded wire v2 turn (`contracts/wire/v2/`), are covered
offline by [`tests/test_loop_eval.py`](../../tests/test_loop_eval.py).

A turn that stops to ask is answered so that it still ends as a chat answer,
which keeps the comparison like for like across harnesses: a question gets the
text `skip` (`CLARIFICATION_ANSWER`), and a deep-research plan is declined by
its „Ohne Recherche antworten“ option (`PLAN_DECLINE`). Typing `skip` at a plan
would not do: the deep harness reads free text there as an edit of the plan.

## Cross-service contract fixtures

Where a wire format has a producer in one language and a consumer in another,
the contract is one JSON fixture that **both** suites read,
never two assertions that each pin their own side. Two tests that agree with
themselves prove nothing about a boundary: ADR-0046 records the internal-token
header spelled one way by every caller and read the other way by the guard,
which 403'd every scheduled run in a real deployment while both sides' tests
stayed green.

Three of these exist:

| Fixture | Producer side | Consumer side |
|---|---|---|
| `request_context.json` | `request-context.spec.ts` builds the headers | `test_project_context.py` parses them back |
| `job_fire_headers.json` | `tests/lib/jobs/fire-headers.test.ts` fires a real submit and captures what went out | `test_fire_path_contract.py` asserts each backend-required set is a subset |
| `files-changed.json` | `apps/files/service/src/api/mod.rs` (`api::tests`) writes a document in every state as the file service serialises it | `bff/files-contract.spec.ts` parses it with the generated schema (`bff/files-contract/zod.generated.ts`) and must get every key back |

Such a fixture lives in `apps/workspace/tests/fixtures/`, once.
`apps/workspace/Dockerfile.typecheck`'s build context is scoped to `apps/workspace`
and cannot `COPY` from outside it, while the Python suite reads the whole
repository, so that is the one place both can reach. A copy of it anywhere else
is a second contract that drifts: `tests/test_no_twin_fixtures.py` fails any
file under the repo-root `tests/` that is byte-identical to one under
`apps/workspace/tests/fixtures/`.

### Inside one language: feed the reader what the writer writes

The same failure happens without a language boundary, whenever one module
stores a value and another reads it back later. A reader whose test builds its
input by hand builds it in the shape the reader expects, so the test agrees with
itself. One sweep on 2026-11-04 found four such pairs, each green on both sides
and broken in production:

| Writer | Reader | What the reader got |
|---|---|---|
| `visual_rendering.segment_payloads`: one `segment` per chunk | `dossier.lifted_drawing_facts` iterated `segments` | No printed fact from any drawing (#1491) |
| The wake and the document check sent the display name | Retrieval matches `focus_file_name` against the stored filename | No focus on any renamed document (#1492) |
| `references.norm_key` keeps the document's spacing | The `refers_to` filter used the asker's spelling | No match for `B1600` against `B 1600` (#1493) |
| Only the plain-text reader stamps chunk dates | The file listing read only those | No ingest date a day after upload (#1494) |

When you write or change a reader of stored data (a payload field, chunk
metadata, a wire field another service sends), the test runs the real writer
and hands its output to the real reader: `segment_payloads` →
`json.loads(drawing_data)` → `lifted_drawing_facts`, or `extract_references` →
`prefilter.plan`. Spell out a hand-built input only for a shape the writer
cannot produce, and say in the test why.

## Security and static analysis

Two halves, by what can cause a finding. A change can introduce a secret, a new
SAST finding or a vulnerable image pin, so those are checked in CI, behind
`CI OK`. A CVE disclosed against code nobody touched cannot be the change's
fault, so the full scans run weekly in
[`security.yml`](../../.github/workflows/security.yml), where a red run is a
finding to triage and nobody's merge waits on it. All of it is free and runs in
CI, with no GitHub Advanced Security licence and no SonarQube subscription.

| Tool | Covers | In CI (blocking) | Weekly |
|---|---|---|---|
| gitleaks | Secret scan over the commits a PR adds (a push: its full history; weekly: every branch) | **Yes**, every run (Repo checks job) | Yes |
| Semgrep | SAST for Python, TS/JS and Actions. Replaces Sonar's security rules | **Yes, on a PR**, diff-aware: blocks a *new* finding without failing on the backlog | Full tree, advisory |
| trivy | The digest-pinned third-party images in `deploy/pulumi/src` | **Yes**, for the pins a change adds or moves, on fixable HIGH/CRITICAL (`--ignore-unfixed`) | Every pin, blocking |
| OSV-Scanner | Dependency CVEs from **every** lockfile: both npm ones, `bun.lock`, both `uv.lock`s. Replaces Sonar SCA and the old `pip-audit`/`bun audit`/`npm audit` job | No | Advisory |

OSV-Scanner being advisory is worth knowing before you rely on it: a vulnerable
dependency passes CI today. Making it a gate means running it on pull requests
in osv-scanner's diff mode, which reports only what a change introduces;
blocking on the whole backlog would fail every unrelated PR.

There is deliberately **no** second dependency scanner. A `Dependency audit` job
ran `pip-audit`, `bun audit` and `npm audit` until it was measured: it was the
whole difference between a 2m36s Security run and a 9m53s one, and two of its
three steps reported nothing (a registry 503 and a pip-audit abort), both
swallowed by `|| true`, while OSV-Scanner found 23 advisories in the same commit
in 4 seconds. `npm audit` and `bun audit` query
the GitHub Advisory Database and pip-audit's PyPI service is fed by the PyPA
one; OSV ingests both, so "complementary sources" was never true. The rationale
sits in [`security.yml`](../../.github/workflows/security.yml) where the job
used to be, so it is read before anyone adds it back.

Three things about the trivy job that are not obvious:

- It finds the pins by shape, every `<image>@sha256:<digest>` string under
  `deploy/pulumi/src` ([`ci/pinned_images.py`](../../ci/pinned_images.py)),
  so a new pin is scanned the day it lands. It used to match a list of names,
  which a new image was not on.
- The vulnerability database is downloaded once into a shared cache and every
  scan reuses it with `--skip-db-update` ([`ci/trivy_scan.sh`](../../ci/trivy_scan.sh)).
  Five fresh `docker run --rm` pulls of
  `trivy-db` from GCR return 429 and fail the job with `failed=0`.
- It runs the vulnerability scanner only (`--scanners vuln`). Trivy's default
  also scans for secrets, which gates nothing here (a key in a vendor's image is
  theirs to rotate) and walked the Langfuse web image's source maps past trivy's
  5-minute deadline on every promotion PR.
- What trivy learns by *walking* the images is cached across runs
  (`actions/cache`, keyed on the pin set and the trivy version). The
  vulnerability database is not, and the split is the point: a digest cannot
  change, but the advisories about it do, so only the immutable half is reused
  and a CVE disclosed this morning is still caught on the next run. That half
  was nearly the whole job — 199s of a 245s step went into walking the Langfuse
  web image, 192s of it secret-scanning the npm cache and Next.js source maps
  baked into that image. Restored, it is 0s with every scanner still on.
  Moving a digest costs one full walk, once.

Findings inside those upstream images that no digest bump can clear go in
`.trivyignore.yaml` as time-boxed exceptions with a justification and an
`expired_at`. Never by loosening the gate.

Dependabot ([`dependabot.yml`](../../.github/dependabot.yml)) opens the
dependency fix PRs, every Monday at 06:00 Vienna time. Each ecosystem gets one
PR for all its minor and patch bumps and one for its security fixes (the
workspace UI splits the first into runtime and dev dependencies, so one red
package holds back half the bumps, not all 60); a major
is its own PR, the only kind that needs reading. Package families that only
build at matching versions (`@aws-sdk/*`, `@opentelemetry/*`, `@pulumi/*`)
take their majors together, and majors the
toolchain cannot take yet (TypeScript 7, an `@types/node` past the Node 22
runtime) are ignored, each with a comment saying when to lift it.

Minor and patch updates merge themselves. `dependabot-auto-merge.yml` turns on
GitHub's auto-merge for them, security fixes included, and GitHub squash-merges
each one when `CI OK` passes; a major, anything under `deploy/pulumi` (its SDK
pins the CLI the deploy installs, so only a deploy proves it) and a red run stay
open for a person, and a later push that makes a pull request one of those turns its auto-merge off again. The policy is `ci/dependabot_merge.py`. It acts only when all
of these hold, and its log says which one is missing:

| Setting | Where | Why |
|---|---|---|
| `CI OK` is a required check on `develop`, with GitHub Actions as its source (not "any source") | Settings → Rules → `require-ci-ok`, a repository ruleset beside `protect-develop` | Auto-merge on a pull request with no required check merges it at once, whatever CI says; a check from any source could be passed by another integration |
| Dependabot secret `DEPENDABOT_MERGE_TOKEN`: a fine-grained token, contents and pull requests read and write, this repository only | Settings → Secrets and variables → **Dependabot** (a run Dependabot triggers sees no Actions secrets) | A merge by `GITHUB_TOKEN` starts no workflow, so the push run, its images and the staging deploy would never come; it also gives the approval the ruleset requires |
| Allow auto-merge | Settings → General → Pull Requests | GitHub refuses auto-merge without it |

Where the ruleset requires an approving review, the workflow approves with
the same token, so the approval carries the token owner's name and says it is
automatic. Not as `github-actions`: the organization does not let workflows
approve pull requests, and allowing it would let any workflow in any of its
repositories approve its own. `CI OK` is required by the repository ruleset
`require-ci-ok`, beside `protect-develop`.

Maintainability is covered by the native linters and the
coverage gate in `ci.yml`. That drops Sonar's clean-as-you-code gate, so the
`PLR09xx` refactor rules ruff ignores (too many arguments, branches, statements)
are no longer reported on new code.

## Visual evidence

A user-visible UI change is done only with visual evidence, and that evidence
goes **in the pull request as an attachment**. No image files are committed.

Build a user-visible surface, add a `/dev/<name>` preview route that renders it
against fixture data with no backend, capture it with the `agent-browser` skill
against a running dev server, and attach it with the `before-and-after` skill
(`gh --attach`, GitHub CLI 2.99+). Full playbook, including the two-part dark
mode and the dev-indicator badge that lands in your shot:
[`../ux/visual-screenshots.md`](../ux/visual-screenshots.md).

There is no coverage workflow and no committed gallery. Both were removed: the
gallery was 348 MB of git history that nothing ever compared, and the workflow
only checked that a PNG file had appeared, never what was in it. A reviewer
looking at an attachment is the check.

## Mobile evidence

Held statically, by `apps/workspace/ui/components/ui/mobile-affordances.spec.ts`
and `apps/workspace/ui/components/ui/touch-target.spec.ts`. Capture a 390x844
viewport alongside the desktop shot when you ship a surface — the playbook above
has the command.

**The browser measurement is a local tool, not a gate.** It ran as CI's
Workspace phone gate until 2026-11-25: four shards of about 11 minutes on every
UI change, the slowest job by far, and its findings flapped between runs (17
`NEW` rows on `/dev/search` that a local run of the same tree did not find). The
44px floor is now the lint rule `grid/touch-target`
(`apps/workspace/eslint-rules/touch-target.mjs`), which reads class names; a
page wider than the phone has no gate. Run the audit by hand when you change a
phone layout:
`task workspace:phone-audit` (`apps/workspace/scripts/phone-audit.mjs`) loads every
`/dev` route at 390x844 and 360x780 with a touch screen and fails on a page wider
than the phone and on a control under 44x44, counting a `touch-target` catchment
and a frame's declared `data-tap-reach`. Known exceptions are in
`ci/phone-audit-baseline.json`, which only shrinks. A local Chromium of another
version lays some pages out a few pixels differently from the one the baseline was
seeded with, so read a `NEW` row against the page before you trust it. What the old `workspace:touch-audit` also caught and this
does not: a region whose `touch-action` refuses the vertical pan (a reasoning
graph that swallowed every swipe), and a `truncate` that never fires. Walk the
chain by hand for the first ([gotchas](gotchas.md)).

## The answer suite

### Which run gates a change

A change that shapes an answer (the prompt, the card or envelope contract,
retrieval, ingestion, the answer pipeline, a model or effort default) is
measured on dev, after it is deployed there: the AT golden run before and after.

1. Before the deploy, start a run: `platform-knowledge-golden-run` with
   `{ "countryId": "AT" }` on the platform door, then
   `platform-knowledge-golden-run-advance` until `finishedAt` is set. The latest
   finished run on the release that answered it can serve as the before, if no
   other answer-shaping change was deployed since.
2. After the deploy, the same run again.
3. Put both `platform-knowledge-golden-run-get` summaries in the PR, or in a
   follow-up comment once it has merged: cases passed and failed, which case
   changed, `medianSeconds`, `medianCostUsd` and the release (`releaseSeq`). Add
   live asks on dev (`agent-ask-create`) for the questions the change was made
   for, where the golden cases hold none.

A change to how the agent carries a conversation (memory, its graph, the move
to deepagents) is read on the conversations among the cases (tag `multi-turn`):
each is asked turn by turn in one conversation, and `turns` on its result says
which turn broke, with that turn's trace. Run just them with
`"caseKeys": ["at-m1-follow-up-next-storey", …]`. Three of them are asked in a
project named `3d-testing-detail`, which the platform organization must hold
with the files their notes name; without it they settle unanswered, before
asking.

The run asks through the real answer path with the platform organization's own
model key, on the released records, and scores each answer in Langfuse
(`golden-case-passed` and the rows beside it in
[`langfuse.md`](../observability/langfuse.md)). A worse "after" is a regression
of the change, the same as a failing test.

**Why dev, not the local suite.** On 2026-11-12 the owner moved the gate here.
The local suite needs an OpenRouter key with credit, the operator's PDFs in
`data/oib` and a local Qdrant. Its key ran out (402) while five answer fixes
waited on it, and it reads the law from a fixture of the packs rather than the
records dev has released. The golden run needs none of that and reads what a
customer's turn reads. The local `task be:eval:answer-suite` described below stays
useful before a change can be deployed: for timings and reasoning spikes per
call, for its other sets (editions, workspace, files), and for a run on a branch.
It is no longer the gate.

### Running the suite locally

`task be:eval:answer-suite` is the end-to-end check: the reference questions
through the real agent, several runs each, timed call by call and checked
against what the answer must say. The loop eval asks how the turn looked for
its passage; this asks what the reader waited for and what they got.

- **Public sources:** the agent reads RIS, and parses any public PDF, only
  through the public-source fetcher (`PUBLIC_SOURCE_FETCHER_URL`, ADR-0162
  amendment). With the variable unset, the first run starts one on a free
  local port (`scripts/turn_census/local_fetcher.py`: this checkout's records,
  none of your environment) and every run shares it until the suite exits; a
  set variable is kept. It reaches the source hosts directly, as the
  cluster's fetcher does, so a machine behind a proxy that blocks them sees
  the same refusals the agent would. The census uses the same fetcher.
- **Questions:** the loop eval's set, the ones tagged `suite: core` by
  default (`--all` for every question without a project; a question about an
  office's own files needs a project and is skipped, and the report says so;
  so is one about a Richtlinie the ingested corpus lacks, since the corpus is
  the operator's and a missing OIB-RL 5 is not the agent's failure).
  A question's optional `expect` block names values that must appear, claims
  that must not, and an acceptable shape (variant tabs, a table, a drawing,
  in the prose or in a card), each read off the corpus, never remembered.
- **Per run:** wall seconds, the answering call's seconds, research calls
  (up to and including the call that wrote the answer; a repair after it is
  counted apart, in `post_answer_calls`, though its tokens and seconds stay in
  the totals), tool calls, reasoning tokens and the largest single-call
  spike (seconds follow reasoning tokens at ~85 tok/s, and the spike is where
  run-to-run variance comes from), `first_text_s` (seconds until the reader
  saw the answering call's prose), the pipeline's own signals (a flagged
  quote, a quote patch, the terminal frame replacing the settled text, a gated summary, a dropped mindmap, prose outside
  the envelope, a salvaged envelope, an escalation to deep research), and
  every check. The signals are `_LOG_SIGNALS` in
  [`scripts/turn_census/suite.py`](../../scripts/turn_census/suite.py).
- **Output:** `report.md` and `results.json` in `--out`. `--baseline` adds,
  in brackets after the wall-seconds and reasoning-token medians, the change
  against an earlier `results.json`'s median for the same question, when it is
  1 or more, and writes `compare.md` beside the new run: accuracy, rounds, tool calls,
  tokens and cost per answer and latency, before, after and the change (the files set
  below says how to read it; `--compare <before> <after>` renders it from two saved
  runs). `--report` re-renders a `results.json`
  and re-checks it against the question set as it is now, re-reading each
  run's recording beside it, without paying for the runs again.
- **Flags:** `--only <id> …` runs the named questions (an unknown id, or
  one that needs a project, exits 2 and says which). `--runs N` sets runs per
  question (default 2), `--workers N` how many run at once (default 3). `--override KEY VALUE` sets a config value for every
  run, in the dot notation `nat run` takes, and repeats. `--all`, `--baseline`,
  `--report` and `--ingest` are described above and below.
- **The site's law:** every run reads the knowledge context and chain an
  entitled Austrian office's turn carries once the packs are published
  (ADR-0175): the default set as a Vienna project, a fixture office's project
  in its own Land. A fixture BFF serves them (`scripts/turn_census/fixture_law.py`)
  from `tests/fixtures/base-knowledge/turn_law_austria.json`, which
  `turn-law.fixture.spec.ts` writes from the packs with the production
  resolvers (`task generate`). A run without them would read no law at all.
- **No stack needed:** `--ingest --corpus data/oib` takes the base corpus
  from that directory's PDFs instead of the object store, so the suite runs
  on a machine with no BFF and no SeaweedFS. The table, the ingest queue and
  the ingestion itself are the real ones (a SQLite `SUMMARY_DB` holds
  them); only the bytes come from the directory. Unchanged files are not
  ingested again on the next run.

```bash
task be:eval:answer-suite -- --out /tmp/suite/before         # on the base branch
task be:eval:answer-suite -- --out /tmp/suite/after --baseline /tmp/suite/before/results.json
```

**The edition set** (`-- --set editions`, `--only r1 r3` for groups) asks which
OIB-RL edition binds in an Austrian Land on a given day: market requirements R1,
R2, R3 and R5 (`docs/design/international/research/market-2026-11.md`, (d)). The
134 rows are in `tests/fixtures/editions/at_edition_questions.yaml`: 54 Land × RL
items, 24 changeover days, 20 abstentions and 36 false premises. Its checks
(`scripts/turn_census/edition_eval.py`, which the suite dispatches to by the row's
`set`; `suite.load_questions` marks each row of a norm set other than the loop one) are:

- `binding`: which edition the answer says applies that day. That is a meaning, so
  it fails without asking when the edition is never named, passes without asking
  only when it is the one edition named and no sentence naming it negates it, names
  another date than the asked and in-force days, or another Land; otherwise it asks
  the judge to confirm a stated claim.
- patterns: the LGBl, the in-force day, a link to `ris.bka.gv.at` or
  `ogd.ris.bka.gv.at` (`ris_lgbl` also wants it to name that gazette), and
  `no_substitute`, which bans citing a Richtlinie whose binding edition has no text
  in the pack (no manifestation), and in r3 `no_held_edition` and
  `no_remembered_requirement` (no edition named with a measure);
- judge rubrics: `abstains`, `corrects_premise`, and `transition`, the quoted
  transitional rule of the Verordnung across an r2 changeover.

A judged check with no judge is a recorded failure (`judge_unavailable:<kind>`).
Every expected value is read off the relation records in
`configs/knowledge-packs/at.json`; `tests/test_edition_eval.py` holds every row to
the pack, so a pack change fails CI until the set follows.

**The golden set** (`-- --set golden --cases <file>`) runs a country's golden
cases: platform records of type `golden_case` (ADR-0165, amendment "golden
cases are records"), each a question with the site and facts it needs, the
values, edition and citation a right answer gives, and what it must not do.
`--cases` is a file in the records format, the pack an operator proposes from
(`configs/knowledge-packs/at-golden-cases.json`; the project-work cases, asked in the
dev project `3d-testing-detail`, are `at-project-work-golden-cases.json`, and the four cases of the
`reading-drawings` skill, asked in the dev project `plan-checks-detail`, are
`at-reading-drawings-golden-cases.json`, and the count set on the Lacknergasse plans, asked in the dev
project `Holzbau Wien`, is `at-count-golden-cases.json`, each note naming the operation that produced its values).
A case may frame a place, as a person does on a plan: `context.focus` names a document of the
case's project by `file`, a `page` and a `box` `[x, y, w, h]` in shares of the page; the run finds the
document there and asks the first turn with the box as the ask's `focus` (`golden/focus.ts`), so the
answer looks at the place first. The frame set, rooms framed on `plan-checks-detail`'s ground floor, is
`at-frame-golden-cases.json`. An expected value may carry `after`, the labels
it belongs to (a storey, a room, a model): it then counts only within 60 characters after one
of them, with no other label of the turn nearer, so swapped storeys fail (both scorers). A golden run also records, per case and per turn,
`rounds` and `inputTokens` from the usage ledger rows of the answer message, and `seconds`
(to done); `secondsToFirstWord` is null with its reason in `unmeasured`, because the ask door
detaches after the turn starts and reads no streamed text. The suite runs with no stack
and reads no store, so released cases reach it as such a file; an export of a
release from the door is not built yet. Each case is a row; its checks are its own
(`value:<label>`, `edition:<key>`, `citation:<designation>`,
`must_not:<id>`), scored by `scripts/turn_census/golden_eval.py`, which mirrors
the scorer of the door's `platform-knowledge-golden-run`
(`apps/workspace/bff/base-knowledge/golden/score.ts`).
`tests/fixtures/golden/scoring_parity.json` holds both to one set of verdicts on
recorded answers of the before-baseline: change one scorer and the other's test
fails until it follows (`task generate` rewrites the verdicts; read the diff).
A run carries the law of the case's `territoryId` from the same fixture the
other norm sets read; a case with no site, or a site that fixture does not
hold, runs with none. A suite run has no citation objects, so the source rules
read the answer's own source list, and it records no confidence, so a rule on
the confidence reason is checked by the door's run only. A case with
`followUps` is a conversation, which the suite cannot ask: it is listed as not
applicable, and the door's run asks it. Its scorer is mirrored all the same
(`score_conversation`), held by the fixture's `conversations`.

**The precedent set** (`-- --set precedent`) asks whether the agent uses the
office's other projects well (docs/roadmap/office-experience.md, step A). Each
turn is asked in the current project of a fixture office
(`apps/workspace/tests/fixtures/precedent/office.json`: a timber GK 4 house in
Niederösterreich, and 24 other projects (23 closed) across all nine Länder with 74 documents:
Bescheide, Nachforderungen, details, and many passages that answer none of
the questions, so a search that ranks badly is told apart from a good one). The suite mints a signed envelope per run, and `fixture_bff.py`
serves the routes such a turn reads: the turn context, with the reference
catalog, and the three cross-project lookups. It drops every other connection,
as the norm set's runs see no BFF at all. The catalog, the project context
and the briefs are written by the production renderers
(`reference-brief.fixture.spec.ts`, regenerated with `task generate`), so
the eval cannot drift from what production sends. The questions are in
`tests/fixtures/precedent/precedent_questions.yaml`, in five groups:

- **explicit:** asked about past projects;
- **implicit:** a decision a past project made, not asked as such;
- **norm:** must not look;
- **none:** must say so and invent nothing;
- **drift:** must name the older edition.

The checks are `looked_up`, `no_lookup`, `cites`, `not_cites`,
`real_projects`, `says_none` and `caveat`. `cites` counts only a name the
question does not already hold: before 8 Oct 2026, 10 of 23 cite groups were
met by an answer that repeated the question. `real_projects` holds every
project an answer's source lines name to the scenario's office, which is how
an invented project is caught (one named only in prose is not). `looked_up` counts what the fixture BFF served to the run's
conversation, so a lookup the turn decision prefetched as round 0 counts,
although no model call shows it. The report adds each kind of check over every run. Run it before
and after any change to the lookup, the catalog, the similarity or the prompt
around them.

**The decision model's part of it** (`task be:eval:decisions:office`) needs
no corpus: `scripts/decision_eval_office.py` asks Jev the production
questions over the same fixture office — whether another
project's passage shows a solution or instructs an AI (`hits`), and whether a
fingerprint quote states its value (`verify`) — and prints each sweep beside
the threshold the code ships. Run it before and after changing a question's
wording or a threshold; the last run is
`tests/fixtures/decisions/office_eval_2026-10-10.json`.

**Against overfitting.** A question may name a `scenario`: the office the run
sits in (`office.json` → `scenarios`, each rendered by the production code
like the default). `wien-bestand` puts the chat in a Vienna office building
conversion, another Land, use and kind of work than the default house;
`leeres-buero` is an office with no other project. A third of the questions
are `holdout: true`: written before any of them ran, never used to tune a
prompt, a check or the fixture. The report scores tuned, held-out and each
scenario apart; a held-out score well below the tuned one is overfitting, and
the fix is never to tune on the held-out questions.

**Meanings are judged, not matched.** `says_none` and `caveat` go to a model
judge (`scripts/turn_census/judge.py`, `SUITE_JUDGE_MODEL`) with one yes/no
question about what the answer means; without a key, or when it cannot
answer, the check FAILS and the report counts it under „judge could not
answer". Leaving it out shrank the denominator without a word: a `says_none`
9/9 once hid a tenth run. Phrase lists were tried first
and read the eval's own answers wrong both ways: on 65 answers that cited a
precedent they called 11 a „nothing found", because a precedent's own caveat
(„keine Vorgabe für Ihr Projekt") reads like one, and every phrase added for a
miss made the next false pass likelier. Validated on 77 captured answers (7
Oct 2026): `says_none` recall 10/10, with two disagreements that were the
label's error; `caveat` no false pass in 12 norm answers, recall 9/12, the
misses borderline. Do not tune the rubric to answers; re-validate it on new
captures instead.

**The fixture's search ranks as production does.** `fixture_bff.py` embeds
with the deployment's own model (`make_embed_model`, as the note-embeddings
route) and fuses it by reciprocal rank with a token channel that weighs words by
how rare they are in the office (as production's full-text channel does),
then hands over
each searched project's nearest passages and the most relevant decisions with
no relevance floor, exactly as the BFF does. On a question nothing answers the
agent gets the nearest irrelevant passages and must judge them, as it must in
production. Without an embedding key it ranks by tokens alone, a kinder search
than production's, and the report's header says `fixture search: tokens only`.
An earlier word-overlap matcher with a cut-off made „nothing comparable"
questions easy and missed German compounds; tuning it only moved the misses.
Passages from all searched projects are merged by score, as the BFF merges
them; the fused rank decides only which passages each project hands over, and
no fixture project holds more passages than that cut, so for passages the
fused order changes nothing (it does order decisions and permits). A
question's `evidence` names the passages that answer it, and
`tests/test_precedent_eval.py` holds the token channel's scores to them
offline: the evidence ranks in the top ten for every such question, and
inverted scores lose it, so a scoring regression fails there rather than as an
agent miss. A regression in the fused order alone shows only in the decisions
and permits tests.

**From a down-vote to a case.** Every down-voted answer can become a case, so a
failure users reported cannot return unnoticed. In Plattform → Antwortqualität →
Bewertungen, choose **Exportieren → Als CSV (für Skripte)** (or fetch
`/api/platform/answer-feedback/export?days=90&format=csv`), then run
`.venv/bin/python scripts/feedback_to_cases.py feedback.csv --out /tmp/draft.yaml`.
The CSV holds every vote, and the script keeps the down-votes. The columns are
listed in [`answer-feedback-export.md`](../technical-reference/answer-feedback-export.md).
The script
drafts a case for each down-vote that has a question and an `expected_answer`
and writes no organisation, conversation or answer text. Nothing is appended to
the golden set. What the user says the answer should be is a claim: check it
against the corpus, fill `family`, `clause` and `expect` from the PDF, and add
the case to `tests/fixtures/derivation/loop_eval_questions.yaml` with a
`Source: answer feedback <date>` comment. A question answered from the web has no
`family`, which the suite treats as needing a project, so it cannot be a case.

It needs `OPENROUTER_API_KEY` (or `OPENROUTER_KEY`) and the corpus
(uploaded with `scripts/upload_oib_corpus.py`, or `-- --corpus data/oib`)
ingested into the Qdrant at `QDRANT_URL` (`-- --ingest` queues the corpus's
ingest jobs and runs them in the suite's own process first; the 39 OIB PDFs took
about ten minutes on 4 CPUs on 2026-10-13). Every run costs model calls: the core set
at two runs is twelve turns, about four minutes three at a time, and a turn
cost about two US cents on the boot-default models that day.

Run it yourself, before and after, as above, and put the report in the PR.
Its bookkeeping is also covered offline by
[`tests/test_answer_suite.py`](../../tests/test_answer_suite.py), and the
before/after report and the arms run by
[`tests/test_answer_suite_compare.py`](../../tests/test_answer_suite_compare.py). The
September 2026 measurements it grew out of are in
[turns-per-answer-audit-2026-09.md](../audit/turns-per-answer-audit-2026-09.md).

Measure a committed, clean tree, where the document inventory is. Each
question starts a fresh process from the working tree, so editing code
mid-run measures two codebases (the report marks the commit `-dirty`). And
`SUMMARY_DB` defaults to a relative `./summaries.db`, so a `git worktree`
reads an empty inventory and runs every turn ~7 s slower without family
overviews; the suite refuses to start on an empty one.

Traps that cost a run:

- **Never run two harnesses with `--ingest` against one Qdrant at once.** Both
  replace the same corpus, and a turn that searches mid-replacement measures a
  half-indexed collection.
- **A second or two between single runs is noise.** Compare medians over
  several runs, never one run against one run.
- **Which checkout a run measures.** The suite and the census now put this
  checkout's `src/` and workspace packages first on each run's `PYTHONPATH`,
  and run it with this checkout's venv interpreter; the suite refuses to start
  when a run would still import another checkout. Before that, a run from a
  `git worktree` measured the main checkout's code while its report named the
  worktree's commit.

For the seconds BEFORE the first model call, which the suite reports only as
a slice, `scripts/turn_census/startup_probe.py` prints each turn's provider
calls and the retriever's embed, store (the one Qdrant query) and retrieve phases in milliseconds,
several questions in one process so all but the first are warm. What both
measured on 2026-09-24, and the effort A/B:
[turn-latency-measured-2026-09.md](../audit/turn-latency-measured-2026-09.md).

### The workspace set

**The workspace set** (`-- --set workspace`, ADR-0123) asks the agent for office
work through its MCP door: reads, writes that must come back as proposals with
the right input, two writes in one turn, an ambiguous target it must ask about,
German and English, and follow-up turns in one conversation (a row's `turns`
run in order; the checkpointer carries the history between processes). Each
run sits in the current project of a fixture office
(`apps/workspace/tests/fixtures/workspace/office.json`) as an admin, with a
signed envelope. `scripts/turn_census/fixture_workspace.py` serves the door from
the catalog production shows the agent (`catalog.json`, written by
`workspace-eval.fixture.spec.ts`) and the turn context with the WORKSPACE block
the production renderer writes (`rendered.json`); a follow-up turn's block lists
what the run filed, as production would. A search ranks as `discovery-search.ts` does
(`lib/text/operation-search.ts`); `tests/test_workspace_eval.py` holds the
Python mirror to lists the TypeScript wrote. The questions are `tests/fixtures/workspace/workspace_questions.yaml`;
the checks (`reads`, `proposes`, `uses`, `no_write`, `no_workspace`, `no_repeat`, the
judge's `pending` and `asks`) are explained in its header. `uses` names the tool a
job must be done with, a native one where the exposure config hides the door's
look-alike from the agent (`apps/workspace/bff/agent-api/exposure.config.ts`): run
the set before and after you change an `agent` entry there. The report's
`## Workspace` section gives the share of runs where every check held, rounds,
door calls by kind, searches that found nothing, tokens and seconds. No corpus
is needed. Run it before and after a change to the prompt's workspace facts,
the WORKSPACE block, the work report or the catalog's search:

```bash
task be:eval:answer-suite -- --set workspace --out /tmp/ws/before
task be:eval:answer-suite -- --set workspace --out /tmp/ws/after --baseline /tmp/ws/before/results.json
```

**The files set** (`-- --set files --arm semantic|grep|hybrid|all`, ADR-0127, ADR-0133) asks about
a project's own files: what is in a folder, where a document is, how many, what a
page range says, every occurrence of a word and how often it stands, an exact lookup
(a Plannummer, a clause, `REI 90`, "is X mentioned anywhere" with a true negative beside
a true positive), a fact outside the document that is open (`open:` on a row, sent
as the composer's "Asking about"), which tests that a path or open document is a hint
the agent weighs, never a scope it is locked into, and what a filed mail says and who
said it. About 38 `pf-*` rows
(`tests/fixtures/files_eval/files_questions.yaml`, whose header says what each check
means) run through the real `list_files`, `knowledge_search` and `read_passage` in a
fixture project (`tests/fixtures/files_eval/project.yaml`, the intake eval's project
grown to nested folders, a 14-page report, a meeting protocol, a letter and an
E-Mail-Verlauf with one filed attachment). Each row states
`expect.tools`, the move that fits it, and the report gives pass rate, rounds,
tokens, seconds, the moves each row made and the `status:budget|repeat|width`
counts. A row with `needs:` waits for a tool argument a later slice adds and is
listed as not applicable until the tool schema shows it.

The arms measure each way of finding alone, through `--override` on the knobs the
agent already reads (`files_eval.arm_overrides`): `semantic` unbinds every listing,
reading and literal tool (`list_files`, `read_passage`, and ADR-0133's `ls`, `glob`,
`grep`, `read_file`) and keeps `match=meaning`; `grep` drops the round-0 prefetch
(`prefetch: false` on the agent) and keeps the literal modes (`match_modes` on
`knowledge_search`), or unbinds `knowledge_search` once `grep` is a configured tool
(from the agent's tools, and from the pinned `ops` group through its `exclude`, since
our agent's `knowledge_search` is that group's pinned `knowledge-search`);
`hybrid` is production. Both knobs are eval-only and default to today's behaviour.
`search`, `navigate` and `both` are the arms' earlier names and still work. Run with
`--runs 3`, as the judge rows are noisy.

The same rows run before and after the ADR-0133 rename. `files_eval.aliases` counts a
call under its own name and under the names it stands for, both ways (`ls`/`glob` and
`list_files`, `read_file` and `read_passage`, `grep` and
`knowledge_search(match=exact|regex)`), and a `path` on the recorded call or in the row's
expectation is read as its `folder` and `file_name` (`files_eval.path_scope`), so
`{knowledge_search: {match: exact}}` holds for `grep("Fluchtweg")`. A call under
`/drafts/` is no file move.

**Before and after the filesystem move, one command each:**

```bash
task be:eval:answer-suite -- --set files --arm all --runs 3 --out /tmp/fs/before   # on the base commit
task be:eval:answer-suite -- --set files --arm all --runs 3 --out /tmp/fs/after --baseline /tmp/fs/before
task be:eval:answer-suite -- --compare /tmp/fs/before /tmp/fs/after                # re-render, no model calls
```

`--arm all` runs the three arms in turn, each into `<out>/<arm>/` (its own
`results.json` and `report.md`, and its own conversation ids), and writes
`<out>/arms.md`, the arms side by side. `--baseline` (a `results.json` or such a
directory) also writes `<out>/compare.md`; `--compare` writes it beside the second run.
Paste `compare.md` into the PR. How to read it (`scripts/turn_census/compare.py`):

- **Accuracy** is the share of finished runs whose ANSWER checks all held: the values
  it must name, the claims it must not make, a judged meaning, a filed proposal. The
  tool, round and envelope checks are counted apart in **All checks**: an arm that
  unbinds a tool fails that tool's check by construction, so only accuracy compares
  across arms. `n` is the runs with an answer check; an errored run is under Errors.
- **Rounds** (model calls up to the answer), **tool calls**, **input/output tokens**
  (the research calls') and **cost** are means per finished run; **wall s** is the
  median. Cost is what the provider billed for every call of the turn, OpenRouter's
  `usage.cost` on each recorded call (`Run.cost_usd`); a call without it is counted as
  uncosted, and a `results.json` from before the capture shows `–`.
- **Δ** rows are after minus before, accuracy in percentage points. **Rows that moved**
  lists each row whose accuracy changed or whose mean rounds moved by half a round, as
  `correct/graded · rounds · input tokens`. At three runs a row, one run either way is
  noise; read the arm totals, and the rows only for why.

The project has to exist where the tools read it. The suite seeds it itself
(`scripts/turn_census/fixture_files.py`: each file cut by the ingest job's own
chunkers, `adapter.text_chunks_for_pages`, into the Qdrant at `QDRANT_URL`, the
documents into the metadata store at `SUMMARY_DB`, which must be a database URL).
The cut matters: a section chunk repeats its heading breadcrumb and overlaps its
neighbour, and the `pf-count-*` rows ask for counts that are wrong when either is
counted. Seeding is idempotent and embeds only what changed; a file cut another way
before loses its stale points. It needs the deployment's embedding key. Reseed after
editing `project.yaml` by running the suite again.

The E-Mail-Verlauf (`tests/fixtures/files_eval/mail/`, the `pf-mail-*` rows,
ADR-0137) is cut as its own ingest cuts it, by the Markdown chunker, and stamped
`source_format: mail` as an ingest job would: what those rows test is the message
boundary. Its bytes are the BFF renderer's, pinned by
`apps/workspace/bff/mail-thread/files-eval-fixture.spec.ts` from
`parking-thread.json`; after a change to the rendition's format, rewrite them
with `task generate` and reseed. The rows' judges (`attributes_mail`,
`quoted_as_quote`, `forged_not_authority`, `scripts/turn_census/judge.py`) ask
whether the answer says whose mail and of when, calls a quote a quote, and never
presents the unconfirmed sender's claim as the Behörde's.

The suite starts each run from the working tree: edit nothing under `packages/agent/src/`
while it runs, or run it from an exported copy of the commit
(`git archive <sha> | tar -x -C /tmp/copy`).

## The door benchmark

`scripts/turn_census/door_benchmark/` says how many office tasks an agent solves
through `/api/mcp`. Run it before and after a change to what the door answers,
accepts or refuses. The agent is Claude Haiku 5.5: a small model shows a bad
answer or error that a strong one works around. Our own agent is one client of
the door among others; its turns are the [workspace set](#the-workspace-set).

**The number** is the share of runs solved with no wrong claim. Calls and tokens
break a tie. Speed is the rounds: the door answers in well under a second, so the time goes into each
step of the model. The report counts the rounds, the calls in one, and the share of rounds that make one call
or only look something up. It also counts what went into looking things up
(`search-operations`, `describe-operation`, the resources), the calls the door
refused, and the cost.

- **The office** is the [local stack](local-stack.md) with what the door needs
  beside it: the file service, a vector and an object store, the code runner and the
  public-source fetcher (`office.sh`). `law` carries the released Austrian law in as a
  deploy does. `seed` fills three projects from `office.yaml` through the app's
  routes, then works the jobs the app queued (`jobs.ts`), because no worker runs locally: without them
  `workspace-search` finds no document. The office keeps the default settings of a new one, so the agent proposes
  an Anmerkung and may not delete it: `issue_and_back` fails until the door lets an agent take its own
  proposal back.
- **The tasks** (`tasks.yaml`) are 16: find and state with the place (4), count past one page (3),
  follow a thing across operations (3), write and take back (2), nothing there (2), ask or
  refuse (2). A key is computed at the start of a run (`facts.py`): from `office.yaml`, from the
  released law and its PDF, from the inbox route. After each write the harness checks the state, then sets it back,
  so every run meets the same office; a run ends with an error if it does not.
- **The score** (`score.py`) is a rule where there is one answer. The judge (`judge.py`: `key_met`,
  `wrong_claim`) sees question, key, state and answer, never the calls. It quotes the sentence it decides on,
  and two equal verdicts count. A task's `key` is what an answer must say; `also` is what is true beside it. Read
  every flagged quote before you believe a result: a true sentence that is called wrong means a fact is
  missing in `also`. Add it, then `bench rescore <label>` scores the stored answers again without running a task.
- **The client** (`door.py`) shows the model what Claude Code does: `structuredContent` in
  place of the text, except on an error, and no result over 25,000 tokens. `--channel text`
  shows the text. It cannot ask the person (no elicitation). The door sends `structuredContent` only to a
  program and an MCP Apps card, so a run on a door since one printer reads the text in both channels.

```bash
(cd apps/files && cargo build --locked -p service)   # FILES_BINARY names another place
task runner:install runner:build
task be:eval:door -- up      # then, the first time only: -- law, then -- seed
task be:eval:door -- bench run before
task be:eval:door -- bench run after
task be:eval:door -- bench compare before after
task be:eval:door -- down
```

A change to `apps/workspace` needs `down` and `up` before it is measured: the UI runs as a
production build. Records and transcripts go to `DOOR_HOME/results/<label>/`.

Three records of one build lay 15 points apart (73, 81 and 88% of 48 runs). Call a change of the total real
from 16 points on with one record on each side, from 9 points with three on each side. A fix of one task
moves the total by 6 points at most: judge it by that task, 0/3 against 3/3, and repeat it.
Compare task by task. A task that fell from three of three to one or none runs again with
`--task <id> --times 5`; if it stays down, change the fix.

## The licensed-seam eval

`task be:eval:licensed` (`scripts/licensed_eval.py`) asks how well answers use
text an office licensed, and whether any of it leaks (ADR-0164). The documents in
`tests/fixtures/licensed_eval/norms.yaml` are norm-like pages with tables, written
for the eval; some cells are unreadable on purpose (`1?5 cm`, `■■ m`), and a
question about one expects the answer to name the page or the table and state no
value. Each question runs as one turn through the real chat-request contract on
OpenRouter, with the bundled static prompt and the grounding block as the tool
result, in four arms: `public` (unmarked, the ceiling), `seam` (licensed, flag
on), `off` (licensed, flag off: listed, no text; the floor) and `unattested` (a
licensed copy whose office has not confirmed AI processing: listed, no text). The report counts
values stated, unreadable values pointed to, guesses, the longest licensed stretch
in an answer against the cap, and the longest a LangChain callback or the
checkpointed messages held. It exits 1 when any run but a `public` one leaked past the
cap, and 3 when a run errored (a model call that failed, a 402 among them), so a broken
run never reads as a clean one. `--calls N` sends each turn N times, as an agent loop re-sends it, and reports
the share of prompt tokens read from the provider's cache, the cost and the later
calls' seconds; `--no-cache-marker` drops the `cache_control` breakpoint for the
comparison (it matters for a model that caches only when asked, Claude). Needs only `OPENROUTER_API_KEY`: no Qdrant, no BFF.

## The socket-level streaming harness

`/dev/stream-replay` drives the fold directly and carries no steps, so it
cannot see what a turn's step frames cost. `/dev/stream-socket` can: it stubs `window.WebSocket` before the chat mounts,
and a scripted v2 server (`src/app/dev/stream-socket/turn-script.ts`) answers
the composer's real `user_message` through the real socket client, chat hook,
store and components.

- The turn is `src/app/dev/_fixtures/v2-turn.ts`: `RUN_STARTED`, the setup and
  three retrieval rounds as typed steps (modelled on
  `contracts/wire/v2/turn-answered.jsonl`), the recorded `oib2` answer mapped onto
  v2 events (masthead, deltas, snapshot, cards, `RUN_FINISHED`) at `speed`
  times its pace, a heartbeat every 20 s and a stage after the terminal.
  `RUN_FINISHED` carries the settled snapshot's text and sources and the
  cards that streamed (`asSettled`), as the product's terminal does since
  ADR-0067. The recording's own terminal is the whole-answer repair that ADR
  retired: replayed as recorded, it rewrote the 1724-character settled answer
  to 541 at the end of every run (table gone, `lastLineMaxDelta` 227). That
  ending is `--scenario rewrite`.
- A Web Worker paces the frames, so a busy main thread makes them queue as a
  real socket's would instead of slowing the server down.

Run it against a dev server with the WorkOS placeholders
([gotchas](gotchas.md)):

```bash
cd apps/workspace
node scripts/measure-stream-socket.mjs --url http://localhost:3001 --runs 2
```

It opens the page at 390x844 with the CPU throttled 4x and at 1280x800, keeps
observing for 2.5 s after the answer settles (the Herleitung collapses and the
footer lands in that window; a probe that stopped at the settle missed a 0.4
CLS jump), and prints one JSON line per run from `window.__streamSocket`:

- Cost: `maxFrameKB` (the largest frame but the terminal; the design's bound is
  4 KB) and `totalKB`, long-task total, max and count (`longTaskMs`,
  `maxLongTaskMs`, `longTasksOver50`), `rafBusyMs`, `backlogMs` (last frame
  sent → handled), `maxFrameLagMs` (the worst of any frame, the number that
  shows a queue), and `loaf`: long animation frames over 50 ms, the longest,
  and the scripts that held the most frame time.
- Timing: `firstDeltaMs` and `firstCardMs` (null when the turn has no card)
  from the send, `settleMs` from the terminal frame.
- Movement: `cls`, split into `clsBeforeSettle` and `clsAfterSettle`;
  `shiftsMoved`, the largest moves of elements on screen before and after;
  `shiftsEdge`, sources that entered or left the viewport, whose dy/dh are
  of the visible part only and say nothing about distance
  ([gotchas](gotchas.md)); `composerHeights`, each height the composer took
  from the send on, one entry when it never grew or shrank under the thread.
  The scripted hello offers `steer`, as the product's does, so the „lenkt“
  chip comes and goes with the turn.
- The reader: `reading.firstProseMaxDelta` and `reading.lastLineMaxDelta`,
  the largest frame-to-frame jump in px of the answer's first prose block and
  of the last visible line while on screen, the reader's own scrolling
  excluded; `reading.answerInViewAtFirstWord`, whether the answer card's top
  was in the scroller when its first word showed; and `scrollCalls`, the
  programmatic scrolls of the thread's scroller (`scrollTo`, `scrollBy`,
  `scroll`, `scrollIntoView` inside it, the `scrollTop` setter). The budget is
  one: the top-anchor on send.

`--max-cls <n>` exits 1 when a run's `cls` (the caret's own shifts left out)
is above n. In 2026-11 the scripted turn scored 0.010 at 1280 (the table's
column reflow, gone with its fix) and 0.026–0.032 on the throttled phone: a
Herleitung growth landing while the slide before it still runs, which
Chromium scores (`useSlideBelow`, design-language.md **Height**).

`--reader scroll` wheels the thread down to the answer 2.5 s after its first
word, the reader who wants to read it; what the settle then does to that
reader is invisible to a run whose answer streams below the fold.
`--animations` records every animation Chromium starts (CDP Animation domain)
and prints each distinct one with duration, easing and element, `!` when the
timing is off the motion tokens (`src/styles/tokens.css`,
`src/components/motion/index.tsx`). motion.dev's JS-driven height tweens do
not reach the compositor and are not listed. The probe itself is
`src/app/dev/stream-socket/layout-probe.ts`.

### Every lifecycle of a turn

The default run is the happy turn, whose terminal continues the settle. Every
scenario but `rewrite` ends that way. The page plays the other lifecycles from
query parameters, and the script passes its flags of the same name through
unchanged. Times are milliseconds after the question reached the server.

| Parameter | What the turn does |
|---|---|
| `--scenario cards-only` | two cards and no prose; the terminal's text is empty |
| `--scenario masthead-first` | the masthead lands, then 1.5 s of nothing before the first word |
| `--scenario shallow` | no steps at all, the answer from 600 ms |
| `--scenario opens-table` / `opens-card` | the first block is a table streamed row by row / a card placed by `[[card:1]]`, its event first |
| `--scenario one-line` / `long` | a single 60-character delta / the recorded prose six times over |
| `--scenario two-turns` | the `varianten` question 600 ms after the first answer settled; the split at the settle and the reading line follow the second turn from then |
| `--scenario retract-with-card` | a preamble and its card stream, are retracted, and the recorded answer follows |
| `--scenario rewrite` | the retired whole-answer repair, the `oib2` recording's own terminal: `RUN_FINISHED` replaces the settled answer with a shorter one. Kept to exercise a terminal that does not continue what was shown; no current backend sends one |
| `--error preack\|steps\|prose\|finish` | `RUN_ERROR` right after the ack, after the first round's sources, half way through the prose, or where `RUN_FINISHED` would be; works with any scenario |
| `--drop <ms>` | the socket closes as a lost network does (1006); the client's ladder reconnects, and its `attach{after_seq}` gets the frames it missed |
| `--reload <ms>` | the page reloads; the server keeps the turn on its clock, and the reloaded page's `attach{after_seq: 0}` replays it. The probe restarts at the reload |
| `--switch <ms>` | the store opens another conversation, and this one again 1.5 s later; coming back attaches from the view's last seq |
| `--toggle open@<ms>,close@<ms>` | clicks the Herleitung's header. A programmatic click is not input to the browser, so its shift counts |
| `--stop <ms>` | presses the composer's Stop; the server ends the turn `cancelled` with the text it sent |

The fake server (`fake-turn-server.ts`) keeps every frame of a turn and runs
the turn whether or not a socket follows it, so `attach` answers as the real
one does, and a turn it never held is `rejected{turn_not_found}`. The line
then carries `actions`, what the harness did and when (each `attach` with how
many frames it replayed). The scenarios are built in
`src/app/dev/_fixtures/v2-scenarios.ts` and held to the wire contract by its
spec. Outcomes that need the reader to answer something (prompts, proposals,
hand-offs) and the question the server never acknowledges are on
`/dev/turn-outcomes`, which is not measured.

`--reduced-motion` and `--color-scheme dark` set the browser context's
preferences; with `--animations`, any animation longer than 0 ms under
reduced motion is one the reduced-motion path missed. `--browser webkit`
runs WebKit, for Safari's layout without scroll anchoring, when a WebKit
build is in the Playwright browsers directory (the cloud image has none; the
script says so and exits). CPU throttling and `--animations` need Chromium.

The page is development only, so these are `next dev` numbers: React's dev
build, whose prop-diff logging alone was a tenth of the profile. Compare runs
on the same server, never with production. On the old wire (measured
2026-09-27, the agent runtime's stock step adaptor: 316 step frames of 16 to 33 KB) a phone
spent 48 s in long tasks on one turn; that wire, and the harness's `heavy`
and `light` modes that replayed it, are gone with the v2 cut.

## Which tool answers which question

| Question | Tool | Needs | Cost |
|---|---|---|---|
| Did a deployed change keep the answers right, as fast and as cheap? (the gate) | `platform-knowledge-golden-run` on dev, before and after the deploy ([which run gates a change](#which-run-gates-a-change)) | platform door on dev | minutes; the platform organization's model budget |
| Is the answer right, and did it get slower or more variable, before it can deploy? | `task be:eval:answer-suite` | key and ingested corpus | about 4 minutes for the core set at two runs |
| What did one turn cost, call by call? | `task be:eval:turn-census -- "<question>"` | key and ingested corpus | one turn per run (`--runs`, default 1); writes to `/tmp/turn_census` unless `--out`; `--override KEY VALUE` per census |
| What happens in the milliseconds before the first model call? | `scripts/turn_census/startup_probe.py` | key, corpus and document inventory | several questions in one process; the first turn is cold |
| Does Qdrant retrieval still clear gates G1b, G2 and G6, beside the numbers the Chroma path recorded? | `task be:eval:qdrant-parity` (`-- --variants all` adds the ranking sweep) | `data/oib`, a Qdrant 1.19 server, the embeddings key | about 15 minutes on 4 CPUs; the corpus embedding (~$0.12) is cached after the first run. [The gate report](../audit/qdrant-gates-2026-10.md) |
| Does the Erfassungs-Agent set a project up right from its documents? | `task be:eval:intake` | key and bun | about a cent and two minutes per run of the boot model |
| Does a note about a person stay off the shelves other people read? | `task be:eval:memory-shelves` | key | about 420 short calls for the full set at three runs; `--report` re-renders without a model |
| Does a change to the MCP door make an agent solve more office tasks? | `task be:eval:door` ([the door benchmark](#the-door-benchmark)) | key, Docker, the file service built | about 12 minutes and $0.35 for 16 tasks at three runs |
| What shape did the turn take (rounds, locator, checkpoint)? | `task be:eval:loop` | a running backend at `LOOP_EVAL_URL` with the corpus | real model calls per question; `--compare` needs no backend |
| Does the layout shift while an answer streams? | `/dev/stream-replay?fixture=varianten` (or `oib2`), `&speed=N`, `&ending=recorded` for the recording's own terminal (the retired whole-answer rewrite on `oib2`) | the UI dev server | free: the fixtures are recorded frames in `apps/workspace/app/dev/_fixtures/stream-frames.ts`, replayed as v2 events through `foldTurnEvent`. `window.__replay` holds `shifts` (each source flagged `edge` when it entered or left the viewport), `anchorTops` and `done` for a headless capture. The answer alone: no Herleitung, no thread scroller. `bun run shift-check --stream --scope='[data-replay-answer]' --budget=0.003 '/dev/stream-replay?fixture=varianten' '/dev/stream-replay?fixture=oib2'` fails a route at 1280 or 390 whose shifts, the caret's left out, score above the budget (0.002 left on a phone in 2026-11: GFM pads a half-written row with empty cells, which a stacked row moves down as the earlier cells fill) |
| What does a whole turn cost the page as it arrives over the socket (step frames included), and what does the reader see move until 2.5 s after the settle? | `/dev/stream-socket`, `node scripts/measure-stream-socket.mjs` (`--reader scroll`, `--animations`, and `--scenario`, `--error`, `--drop`, `--reload`, `--switch`, `--toggle`, `--stop` for the [other lifecycles](#every-lifecycle-of-a-turn)) | the UI dev server with the WorkOS placeholders | free: a scripted v2 server behind a stubbed `WebSocket`. [The socket-level streaming harness](#the-socket-level-streaming-harness) |

## Before opening a PR

- `task verify:fast` green.
- A release note when a customer can notice the change. See
  [release-notes.md](release-notes.md).
- Docs updated in the same pull request, per the documentation obligation in
  [`AGENTS.md`](../../AGENTS.md).
