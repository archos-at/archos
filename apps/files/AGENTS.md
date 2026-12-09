# The file service: `apps/files`

Stores, reads and indexes an office's files. Rust: `reader` (reads a PDF), `passages` (cuts what was read into
passages), `screening` (finds what an office screens for) and `service` (the binary `files`, internal only, port 8700). Tasks and what each test needs:
[`testing-and-verification.md`](../../docs/contributing/testing-and-verification.md#the-file-service-appsfiles).

- Code more than one test target uses goes in the dev-only crate `testing`, never in a module each target includes: a helper one target leaves unused fails `dead_code`.
- A setting added in `service/src/config.rs` gets its line in `filesEnv` (`deploy/pulumi/src/app/files.ts`),
  in the `files` service of `deploy/compose/docker-compose.yaml` and in
  [`environment-variables.md`](../../docs/deployment/environment-variables.md). A missed required one is a pod that never becomes ready.
- A model endpoint added there also gets its stand-in address in the settings of `service/tests/flow/world.rs`, `service/tests/proof/world.rs` and `service/tests/contract.sh`, or they ask the real provider with a made-up key.
- A caller's office and actor come from the token the BFF signed (`api/caller.rs`, ADR-0217), never from a header. A new caller gets a token from `mintFilesToken` or the BFF's `GET /api/internal/files/grant`; `x-internal-token` and `x-organization-id` retire after one release. The service itself calls the BFF and the agent host with `FILES_CALLBACK_TOKEN`: a route it newly calls takes `FILES_CALLBACK_TOKENS` (BFF) or `require_files_callback_token` (agent host) and joins the list in `bff/internal-auth.spec.ts` or `test_files_callback_routes.py`, or answers `403`.
- `task files:test` runs every test of `reader`, `passages` and `screening` and the service's test targets named `understand*`,
  `task files:test:index` those named `flow*` and `index*`. A service target under another name runs in no task and no CI job.
- Never write a contract by hand in `#[utoipa::path]`: it names only the handler's `Path`/`Query` types in `params(...)`; bodies come from the handler's types, refusals from its `Refuses<...>`, a value rule from a `try_from` type with its schema. A Schemathesis finding is fixed in the service, never by loosening `openapi.json` (`task files:test:contract`). Without a local build, take a changed contract from CI: `task files:contract:from-ci -- <run-id>`.
- `flow*` and `index*` share one Qdrant, and the index refuses passages of another embedding. A `flow*`
  test that reads embeds with a stand-in, so it deletes both collections at its start and end.
- A test that asks a model provider is `#[ignore]`, and no task or CI job passes `--ignored`. `task files:test:proof` runs every night on `develop` (`files-proof.yml`), never on a pull request. Run it before you push a change to how work is claimed, settled or retried.
- The toolchain version is in `rust-toolchain.toml` and in the `FROM rust:` line of `Dockerfile`. Move both in one commit.
- The Dockerfile copies named paths. A new crate, or a file the build reads outside `src` and `service/migrations`, needs its `COPY` line and its entry in `tests/test_image_inputs.py`.
