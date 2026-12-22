# The file service: `apps/files`

- A setting added in `service/src/config.rs` also goes in `filesEnv` (`deploy/pulumi/src/app/files.ts`) and the `files` service of `deploy/compose/docker-compose.yaml`. A missed required one is a pod that never becomes ready.
- A model endpoint added there also gets a stand-in address in `service/tests/flow/world.rs`, `service/tests/proof/world.rs` and `service/tests/contract.sh`, or the tests ask the real provider.
- A caller's office and actor come from the token the BFF signed (`api/caller.rs`, ADR-0217), never from a header.
- Whatever parses, draws or decodes claims its bytes through `Room::run` first: one page can take a gigabyte.
- A test target runs only if it is named `flow*` or `proof*`, or sits in a module `against_stores`. Any other runs in no task and no CI job.
- Tests share one Qdrant, which refuses passages of another embedding: a `flow*` test that embeds with a stand-in deletes both collections at its start and end.
- Run `task files:test:proof` before you push a change to how work is claimed, settled or retried; CI runs it only at night.
- Never write a contract by hand in `#[utoipa::path]`, and never loosen `openapi.json` for a Schemathesis finding. Without a local build, take the contract from CI: `task files:contract:from-ci -- <run-id>`.
