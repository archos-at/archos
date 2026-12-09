---
status: accepted
date: 2026-12-09
decision-makers: product owner
consulted: Grid engineering
informed: everyone working in this repo
---

# Callers of the file service prove their office by a token the BFF signs

## Context and Problem Statement

The file service (`apps/files`) holds every office's bytes and readings. Until
now a caller proved who it was by one of two static tokens (`FILES_WEB_TOKEN`
for the web app, its jobs, the purger and the backfills; `FILES_AGENT_TOKEN`
for the Python agent) in `x-internal-token`. It named the office in a plain
`x-organization-id` header. Any process holding a token could name any office,
for as long as the token lived, and the tokens never expired.

The office a call acts for is decided in the BFF, which holds the session.
The file service should learn that decision from a credential the BFF made
for this call or this run, one it cannot forge and that ends on its own.

## Decision Drivers

* A compromised files pod must not be able to get a file service credential
  for an office: what it holds must neither mint one nor obtain one from the
  BFF. The token it shows for its own calls to the BFF and the agent host
  (office keys, allowances, usage, change pushes, conversions) must not be
  what obtains one.
* A credential names one office and one kind of caller, and it ends: within
  minutes for a call, at the run's deadline for an agent run.
* The agent tiers run long turns and research runs, outside any one BFF
  request, and hold no key of their own.
* Moving over must not break a deploy where old and new pods run side by side.

## Considered Options

* An Ed25519-signed JWT the BFF mints, which the file service verifies by the public key
* The existing request-context envelope, HMAC-signed with `INTERNAL_API_TOKEN`
* An HMAC-signed JWT with a secret shared with the file service
* Keep the static tokens and `x-organization-id`

## Decision Outcome

Chosen option: **an Ed25519-signed JWT the BFF mints.** The file service holds
only the public key, so a compromised files pod verifies tokens and cannot
make one.

**The token.** `aud=files`; claims `org` (the office, or `platform` for the
shared corpus), `actor` (`web`, `agent` or `maintenance`) and `exp`. It is sent
as `authorization: Bearer`. The BFF mints with `jose`
(`apps/workspace/workers/files-caller-token.js`, `mintFilesToken`), the file
service verifies with `jsonwebtoken` (`apps/files/service/src/api/caller.rs`,
`CallerKeys`). `web` and `maintenance` reach every route, `agent` only the
routes it reads and writes by, as the agent token did. A token lives five
minutes, or until the `until` it was asked for, and never more than three hours.

**Who mints.** The web app and `bff-jobs` mint a `web` token per call
(`bff/files/client.ts`). The purger mints a `maintenance` token per call
(`purger/files.js`). The Python agent gets its token the way it gets the
office's LLM credential: it asks the BFF, `GET /api/internal/files/grant`,
with `FILES_GRANT_TOKEN`, a token of its own that the route checks in place
of `INTERNAL_API_TOKEN` and the files pod never holds. It keeps the answer
until shortly before it ends (`packages/agent/src/agent/common/files_grant.py`,
`granted`). A chat turn and a research run bind their deadline (`run_until`);
the deadline is always sent, and the token is minted until it. A deadline that
has passed is refused, never turned into a fresh token. When the file service
answers `401` to a held token, the agent drops it, asks for a new one and
tries once more. The backend backfills ask the same way, as `maintenance`
(`FILES_ACTOR`).

**The keys.** The private key, PKCS#8 DER in base64, is `FILES_SIGNING_KEY` on
`frontend`, `bff-jobs` and `purger`. The public key, the `x` of its JWK, is
`FILES_CALLER_KEY` on `files`. Pulumi takes `grid-oib:filesSigningKey` or derives
one from `pgAppPassword`, as it derives the static tokens, and derives
`FILES_GRANT_TOKEN` the same way unless `grid-oib:filesGrantToken` is set.
`FILES_CALLER_KEY` is a comma-separated list, the public halves of
`filesSigningKey` and of `grid-oib:filesAcceptedSigningKey` when that is set.
The tiers roll independently, so a rotation from K1 to K2 takes three deploys,
and every files pod accepts a key before any tier signs with it: (1) keep
`filesSigningKey` at K1, set `filesAcceptedSigningKey` to K2, deploy; (2) set
`filesSigningKey` to K2 and `filesAcceptedSigningKey` to K1, deploy; (3) once
no pod signs with K1, wait three hours, the longest a grant lives, then remove
`filesAcceptedSigningKey` and deploy
([`deploy/pulumi/README.md`](../../deploy/pulumi/README.md)).

**One release with both.** This release accepts both ways and prefers the
token: a request with a bearer token is judged by it alone. A request without
one is judged by the static token and `x-organization-id`, and the service logs
it at info with the caller. Callers send both while the static token is set, so
a files pod of the previous release still admits them during the rollout.

### Consequences

* Good, because a files pod's compromise yields a public key, not the power to
  act for an office, and a leaked token ends within minutes or at its run's end.
* Good, because the office every call acts for is now the BFF's word, signed.
* Good, because the files pod cannot obtain a token either: the grant route
  takes only `FILES_GRANT_TOKEN`, which the pod never holds.
* Good, because the files pod reaches only what it calls. It holds no
  `INTERNAL_API_TOKEN`; it shows `FILES_CALLBACK_TOKEN`, which the BFF accepts
  on `llm-credential`, `ingest-allowance`, `usage` and `files/changed`
  (`FILES_CALLBACK_TOKENS`, `bff/internal-auth.ts`) and the agent host on
  `/v1/documents/learned` and `/v1/renditions/dxf`, and no other route. Pulumi
  derives it from `pgAppPassword` unless `grid-oib:filesCallbackToken` is set.
* Bad, because a holder of `FILES_GRANT_TOKEN` (the agent tiers, the
  backfills and the BFF tiers) can ask the grant route for an `agent` or
  `maintenance` token for any office. Those tiers already act for any office
  by `INTERNAL_API_TOKEN`; the grant adds no reach.
* Neutral, because those six routes still accept `INTERNAL_API_TOKEN` beside
  the file service's token: the agent tiers call `llm-credential` and `usage`
  by it, and a files pod of the release before this one sent it. The files
  Deployment rolls only after `frontend` and `api` have, so no files pod sends
  the new token to a tier that does not take it yet.
* Bad, because the agent tiers now depend on the BFF answering before their
  first file call per office. A refusal is remembered for 30 seconds and the
  call falls back to the static token while it is still set.
* Bad, because the static tokens live one more release, and with them the
  old way's reach.

### Confirmation

`caller.rs` tests that a token by another key, for another audience, expired,
without `exp` or naming an unknown actor is refused. `config.rs` refuses to
start without `FILES_CALLER_KEY`, and `caller.rs` tests that a second listed key's
token is taken while it is listed. `files.spec.ts` (`deploy/pulumi`) fails when
the files pod gets the signing key, `FILES_GRANT_TOKEN` or
`INTERNAL_API_TOKEN`, or a BFF tier loses the signing key; `index-rollout-order.spec.ts`
fails when files no longer waits for `frontend` and `api`. `internal-auth.spec.ts`
fails a BFF route outside the four that takes `FILES_CALLBACK_TOKENS`, and
`tests/test_files_callback_routes.py` (`apps/agent-host`) an agent host route
outside the two. The grant route's spec fails when it admits
`INTERNAL_API_TOKEN` or grants for a deadline that has passed. The specs of
`mintFilesToken`, the client, the purger and the grant route check the claims
each sends. Nothing yet fails a caller that sends only the static token; the
info line is how it is found.

## Pros and Cons of the Options

### The request-context envelope

* Good, because the BFF already signs it per turn.
* Bad, because it is signed with HMAC under `INTERNAL_API_TOKEN`: to verify it,
  the files pod would hold that secret, and with it could impersonate any user
  to the BFF. This holds as long as the envelope is HMAC-signed.

### An HMAC-signed JWT with a shared secret

* Good, because it needs no key pair.
* Bad, because the verifier holds the signing secret, so a compromised files
  pod could mint a token for any office and actor.

### Keep the static tokens

* Bad, because a token names no office and never ends.

## More Information

Follow-up, in the release after this one ships: callers stop sending
`x-internal-token` and `x-organization-id`; the file service stops reading
them, refuses a request without a bearer token, and drops `FILES_WEB_TOKEN`,
`FILES_AGENT_TOKEN` and `FILES_TOKEN` from `config.rs`, Pulumi and Compose.
The Python client drops its fallback. Before that, the info line
`a caller proved itself the retiring way` must have stopped on dev and
production for a full day.
