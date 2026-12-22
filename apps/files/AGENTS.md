# The file service: `apps/files`

- A model endpoint added there also gets a stand-in address in `service/tests/flow/world.rs`, `service/tests/proof/world.rs` and `service/tests/contract.sh`, or the tests ask the real provider.
- A caller's office and actor come from the token the BFF signed (`api/caller.rs`, ADR-0217), never from a header.
- Whatever parses, draws or decodes claims its bytes through `Room::run` first: one page can take a gigabyte.
- Tests share one Qdrant, which refuses passages of another embedding: a `flow*` test that embeds with a stand-in deletes both collections at its start and end.
- Run `task files:test:proof` before you push a change to how work is claimed, settled or retried; CI runs it only at night.
- Never write a contract by hand in `#[utoipa::path]`, and never loosen `openapi.json` for a Schemathesis finding. Without a local build, take the contract from CI: `task files:contract:from-ci -- <run-id>`.
