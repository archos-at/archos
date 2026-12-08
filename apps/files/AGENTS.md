# The file service: `apps/files`

Stores, reads and indexes an office's files. Rust: `reader` (reads a PDF) and `service` (the binary
`files`, internal only, port 8700). Tasks and what each test needs:
[`testing-and-verification.md`](../../docs/contributing/testing-and-verification.md#the-file-service-appsfiles).

- A setting added in `service/src/config.rs` gets its line in `filesEnv` (`deploy/pulumi/src/app/files.ts`),
  in the `files` service of `deploy/compose/docker-compose.yaml` and in
  [`environment-variables.md`](../../docs/deployment/environment-variables.md). A missed required one is a pod that never becomes ready.
- A model endpoint added there also gets its stand-in address in the settings of `service/tests/flow.rs`
  and `service/tests/proof/world.rs`, or both ask the real provider with a made-up key.
- `task files:test` runs the test targets named `passage*` and `understand*`, `task files:test:index` the
  target `flow` and those named `index*`. A target under another name runs in no task and no CI job.
- `flow` and `index*` share one Qdrant, and the index refuses passages of another embedding. `flow`
  embeds with a stand-in, so it deletes both collections at its start and end and runs first.
- A test that asks a model provider is `#[ignore]`. No task and no CI job passes `--ignored`.
- No CI job runs `task files:test:proof`. Run it before you push a change to how work is claimed, settled or retried.
- The toolchain version is in `rust-toolchain.toml` and in the `FROM rust:` line of `Dockerfile`. Move both in one commit.
- The Dockerfile copies named paths. A new crate, or a file the build reads outside `src` and
  `service/migrations`, needs its `COPY` line and its entry in `tests/test_image_inputs.py`.
