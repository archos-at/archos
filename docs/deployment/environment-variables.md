# Environment Variables Reference

All environment variables are organized by category. Variables marked **Required** must be set for the system to function. Variables with values in `deploy/.env` are for the local development setup.

## Where Variables Are Set

| Source | File | Purpose |
|--------|------|---------|
| `.env` | `deploy/.env` (ignored by git) | Local development secrets and overrides |
| `.env.example` | `deploy/.env.example` | Template with all documented variables |
| `docker-compose.yaml` | `deploy/compose/docker-compose.yaml` | Defaults and hardcoded values for Docker networking |
| Code defaults | Python/JS source | Fallback values when nothing is set |

Variables set in `docker-compose.yaml` under `environment:` take precedence over the `env_file:`. Variables from `.env` propagate to both the compose file (via `${VAR}` substitution) and into the container.

---

## LLM Backend

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `OPENROUTER_API_KEY` | Yes* | — | OpenRouter API key. Powers embeddings, the VLM, and the BFF-invoked LLM routes. Because the bespoke LLM call sites now resolve credentials through the shared resolver with **provider inference** (see note below), setting this alone is enough whenever the corresponding base URL points at `openrouter.ai`. |
| `OPENROUTER_KEY` | No | — | Development scripts only (`scripts/turn_census/census.py`, `suite.py`): read as `OPENROUTER_API_KEY` when that is unset, the name the Claude Code cloud environment provides. The agent itself never reads it. |
| `OPENROUTER_PREFERRED_PROVIDERS` | No | `azure/eu,google-vertex/europe,google-vertex/eu,amazon-bedrock/eu-west-1,mistral/eu,azure/swedencentral` | Comma-separated OpenRouter endpoint slugs tried **first** on every zero-data-retention request (`provider.order`, fallbacks allowed): EU hosting is preferred, never required; a model with none of them is served by its other ZDR endpoints. Empty turns the preference off. Guaranteed EU processing is the `eu.openrouter.ai` base URL instead, on OpenRouter's Business/Enterprise plans. Read per request (`common/openrouter.py`). |
| `RESIDENCY_CELL` | No | unset | The residency cell this deployment is (`configs/residency/cells.yaml`, e.g. `eu-at-1`); set it on the agent tier and the BFF alike. Set, every model call is routed into the cell's zone (`openrouter.ai` becomes `eu.openrouter.ai`) and refused outside it, zero data retention cannot be switched off, an organization placed in another cell is refused, WorkOS audit events carry salted hashes of names, and the boot refuses a model endpoint outside the zone or an unknown cell. `OPENROUTER_BASE_URL` must then name the zone's host, since the chat models are built on it at boot. Unset, routing is unchanged (ADR-0167). |
| `AUDIT_NAME_SALT` | With `RESIDENCY_CELL` | unset | Secret key the names in WorkOS audit events (file, project and matched words) are hashed under inside a residency cell: HMAC-SHA256 per organization, `hmac-sha256:` plus 32 hex digits. Unset inside a cell, the names are withheld. Rotating it changes every later hash (ADR-0167). |
| `CORS_ALLOW_ORIGIN_REGEX` | No | `http://localhost(:\d+)?\|http://127.0.0.1(:\d+)?` | Origins the agent runtime's HTTP server allows cross-origin requests from (`general.front_end.cors.allow_origin_regex` in `configs/config_oib_openrouter.yml`, applied by Starlette's `CORSMiddleware`, which handles HTTP only). It does not check the WebSocket handshake: the chat socket authenticates the caller from the handshake's headers (`authenticate_websocket_connection` in `apps/agent-host/src/agent_host/chat_socket.py`) and checks no origin. A deployment whose frontend calls the runtime over HTTP from its own https origin sets a regex matching it. |
| `DEFAULT_MODEL` | No | `openai/gpt-6-luna` | Boot-floor model id for every `llms:` entry in `configs/config_oib_openrouter.yml`. It applies only where neither a platform default (Platform → Models, `platform_model_defaults`) nor an org override exists. **On a deployment the BFF has bootstrapped, that is nothing for the eight `llms:` entries an agent group covers — this variable no longer moves those.** It DOES still fully control `summary_llm` and `rerank_llm`, which have no agent group and therefore always resolve to the config file. **Moving the fleet to a new model is a save in the admin UI, not a change to this variable.** See `docs/architecture/org-model-configuration.md`. |
| `DICTATION_MODEL` | No | `elevenlabs/scribe-v2` | Transcription model for voice dictation in the chat composer (`agent_host/routes/dictation.py`), on OpenRouter's `/audio/transcriptions` endpoint. Not an agent group, so not set in Platform → Models. On the platform's key every call is pinned to zero data retention, so **the model must have a ZDR endpoint** (`openai/gpt-4o-transcribe` has none and fails every call). Chosen in a live test on synthetic clips; real-voice quality is still open: see `docs/architecture/voice-dictation.md`. |
| `DICTATION_FALLBACK_MODEL` | No | `openai/whisper-large-v3-turbo` | Tried only when the primary dictation model failed. Set it empty to switch the fallback off. Same ZDR requirement as `DICTATION_MODEL`. |

*`OPENROUTER_API_KEY` is the one key the shipped config needs: LLMs, embeddings, the VLM and the reranker all route through OpenRouter. Nothing in the repo calls a NVIDIA endpoint any more; `NVIDIA_API_KEY` is not read.

> **Zero data retention.** Every model the platform fixes (embeddings, the reranker, the decision model, `summary_llm`, `rerank_llm`, `card_repair_llm`) is pinned to zero-data-retention endpoints on every request, so any model named here must have one: check `GET https://openrouter.ai/api/v1/endpoints/zdr`. A model without one fails every call rather than send unpinned. `common/openrouter.py` is the one place this is applied.

> **Unified LLM credential resolution.** The bespoke (outside-the-runtime) LLM call sites — the VLM captioner, the embeddings client, the permit-fixture renderer (`scripts/turn_census/render_fixture_permits.py`), and the BFF-invoked `/v1/consistency-check` and `/v1/generate-summary` routes — resolve credentials through one shared resolver (`agent.common.credential_resolution.resolve_llm_credential`). Resolution order: (1) **org BYOK** credential when an organization id is supplied (the two BFF routes forward `x-grid-organization-id`; a BYOK swap changes the api key + base URL only, never the model); (2) the call site's explicit key env var; (3) its fallback env vars; (4) **provider inference** — the conventional key env for whatever provider the resolved base URL points at (`openrouter.ai`→`OPENROUTER_API_KEY`, `api.openai.com`→`OPENAI_API_KEY`). All env reads treat a literal, uninterpolated `${...}` placeholder (a docker compose `env_file` non-interpolation) as unset. BYOK is **not** wired for embeddings/VLM: ingestion is org-agnostic today (no org id crosses `/v1/ingest`) — a known follow-up.

---

## Search

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `TAVILY_API_KEY` | Yes | — | Tavily web search API key. Used by the `tavily_web_search` tool in the workflow config. Production key format: `tvly-...`, dev key format: `tvly-dev-...`. |
| `SERPER_API_KEY` | No | — | Serper.dev API key for Google search. Optional — requires updating the workflow config to enable. Latent in the data-flow register: a deployment with `REQUIRE_AUTH=true` refuses to start while it is set (`configs/subprocessors/`, `docs/compliance/data-flow-register.md`). |
| `JINA_API_KEY` | No | — | Jina AI API key for evaluation. Latent in the data-flow register: a deployment with `REQUIRE_AUTH=true` refuses to start while it is set (`configs/subprocessors/`, `docs/compliance/data-flow-register.md`). |

---

## WorkOS Auth

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `WORKOS_CLIENT_ID` | When `REQUIRE_AUTH=true` | — | WorkOS client ID. Format: `client_xxx`. Read by the frontend and by every backend tier (the chat, api, agent-worker and ingest-worker roles, which all share `backendEnv` in `deploy/pulumi/src/app/config.ts`). It loads the backend's JWT validator, and with `REQUIRE_AUTH=true` the backend refuses to start without one. In Kubernetes it is set on all of them from `grid-oib:workosClientId`; in Compose the backend reads it from `deploy/.env` through `env_file`. |
| `WORKOS_API_KEY` | When `REQUIRE_AUTH=true` | — | WorkOS API key. Format: `sk_live_xxx` (production) or `sk_test_xxx` (test mode). |
| `WORKOS_REDIRECT_URI` | When `REQUIRE_AUTH=true` | `http://localhost:3000/api/auth/callback` | AuthKit OAuth callback URL. Must match the redirect URI configured in WorkOS dashboard. |
| `WORKOS_AUTHKIT_DOMAIN` | No | — | The AuthKit domain of the WorkOS environment (for example `auth.piloti.at` or `xyz-123.authkit.app`), without scheme. The authorization server for the agent door (ADR-0122): `/api/mcp` verifies external agents' bearer tokens against `https://<domain>/oauth2/jwks` with issuer `https://<domain>`, and the OAuth protected-resource metadata names it as the authorization server. Unset: the external door answers 503 and the agent's in-product calls still work. MCP Auth must be enabled in the WorkOS dashboard. Frontend service (BFF); Pulumi sets it from `grid-oib:workosAuthkitDomain` (Staging `grateful-view-25-staging.authkit.app`, Production `prestigious-energy-03.authkit.app`). |
| `MCP_RESOURCE_URL` | No | the app origin from `WORKOS_REDIRECT_URI` + `/api/mcp` | The canonical URL of the MCP server (for example `https://app.piloti.at/api/mcp`): the `resource` in the protected-resource metadata and the `aud` a bearer token must carry (RFC 8707). Set it when the public URL differs from the origin of `WORKOS_REDIRECT_URI`. The A2A door (`/api/a2a`) and the platform door (`/api/platform/mcp`, ADR-0126) take their resources from its origin, so it moves all three. Frontend service (BFF). |
| `MCP_FORMER_ORIGINS` | No | _(unset)_ | During a domain move (`formerBaseDomain`, [domain cutover](domain-cutover.md#connected-agents-keep-working)), the origins the agent doors answered at before it, comma-separated (for example `https://app.dev.piloti.at`). Each door then also accepts a token issued for its URL under a former origin, and on a request whose `Host` is a former host its protected-resource metadata and 401 challenge name that host, so a connector set up before the move keeps working. Set by the Kubernetes deployment from `formerBaseDomain`; unset otherwise. Frontend service (BFF). |
| `PLATFORM_MCP_ADMISSION_TOKEN` | Where the platform MCP gateway runs | _(unset: the route answers 503)_ | **Secret.** The token the platform MCP gateway presents (in `x-internal-token`) to `/api/internal/platform-mcp-admission`, which admits a person whose token names another organization from their live platform membership ([platform MCP gateway](platform-mcp-gateway.md#who-gets-in)). Its own secret, so it opens that route alone. On Kubernetes, Secret `platform-mcp-admission` (key `token`), an HMAC of `pgAppPassword`, created with the frontend while `mcpGatewayEnabled`. Frontend service (BFF). |
| `PLATFORM_MCP_SERVER_URLS` | No | — | The in-cluster MCP servers the platform MCP gateway serves (ADR-0154), comma-separated `https://<host>/<name>/mcp`, for example `https://platform-mcp.piloti.at/langfuse/mcp`. Read only by Platform → Agents, which lists each with its setup; an entry of any other shape is left out. Unset: that section says the gateway is not rolled out here. Frontend service (BFF); Pulumi sets it from `mcpServers` while `mcpGatewayEnabled` is on. |
| `NEXT_PUBLIC_WORKOS_REDIRECT_URI` | When `REQUIRE_AUTH=true` | — | The redirect URI as AuthKit reads it (its only source for it); the BFF reads `WORKOS_REDIRECT_URI` first and falls back to this. Inlined at build time like every `NEXT_PUBLIC_*` variable, so a production image needs it when it is built. |
| `WORKOS_API_HOSTNAME`, `WORKOS_API_HTTPS`, `WORKOS_API_PORT` | No | `api.workos.com`, `true`, — | Where AuthKit sends its WorkOS API calls (JWKS, sessions). Read by AuthKit only: the BFF's own WorkOS client (`bff/workos/client.ts`) is built without them and always calls `api.workos.com`. The [local stack](../contributing/local-stack.md) points them at its test double and redirects the BFF's calls with a preload. |
| `WORKOS_COOKIE_PASSWORD` | When `REQUIRE_AUTH=true` | — | 32-byte random hex string used to encrypt the AuthKit session cookie. Generate with: `openssl rand -hex 32`. |
| `REQUIRE_AUTH` | No | `false` | Set to `true` to require WorkOS AuthKit login. When `false` there is no session at all: the `/dev` previews render, but every page behind a session answers 500 and every session route under `/api` answers 403 (`SessionRequiredError`); there is no anonymous "Default User" on the server. To run the app signed in without a WorkOS account, use the [local stack](../contributing/local-stack.md). Read by the frontend and by the backend. On the backend, `true` enforces job access control (a job reaches its owner, and a caller whose signed envelope places it in the job's organization and project, or for reads its conversation; ADR-0084), the signed-envelope rule for WorkOS callers, and the validator requirement at boot, on every request. In Kubernetes it is set on the frontend and on all four backend tiers (chat, api, agent-worker, ingest-worker) from `grid-oib:requireAuth`, the same value for each (default `true`). In Compose the backend reads it from `deploy/.env` through `env_file`, and the default there is `false`. |

---

## Database

> **The passwords in the "Default (Docker)" column are development values and
> nothing else.** `grid_app_rw_dev` and `aiq_dev` are in this repository, so they
> are public; they exist so `docker compose up` works on a laptop against a
> throwaway Postgres that is not reachable from anywhere. A deployment must
> inject its own — compose reads `APP_RUNTIME_PASSWORD` and
> `SERVICE_PASSWORD_POSTGRES` from the environment, and Kubernetes takes them from the `pg-runtime-credentials` and
> `pg-app-credentials` Secrets. If you can reach your database from outside the
> host, these defaults are already wrong for you. Note also that the default
> compose stack publishes Postgres on `5432`; bind it to `127.0.0.1` or drop the
> port mapping on anything that is not a laptop.

| Variable | Required | Default (Docker) | Default (Local) | Description |
|----------|----------|------------------|-----------------|-------------|
| `APP_DATABASE_URL` | Yes | `postgresql://app_rw:grid_app_rw_dev@postgres:5432/app` <!-- pragma: allowlist secret (documented compose default) --> | `postgresql://app_rw:…@localhost:5432/app` | PostgreSQL URL for the Next.js BFF application database (Drizzle ORM), and for the purger and the `bff-jobs` worker. Connects as **`app_rw`**, the least-privilege role: DML only, no DDL, and subject to row-level security, so a query that loses its organization filter returns no rows rather than another tenant's (ADR-0041). Pointing this at the owner credential silently disables enforcement — RLS does not apply to a table's owner. |
| `APP_RUNTIME_PASSWORD` | No | `grid_app_rw_dev` | n/a | Compose only, and only a substitution into the DSNs below — the ROLE's password is set from `APP_DATABASE_URL` by `scripts/ensure-rls-roles.mjs`, so the two cannot drift. On Kubernetes CloudNativePG reconciles the role from the `pg-runtime-credentials` Secret (Pulumi config `pgRuntimePassword`, which is **required and has no fallback** — sharing the owner's password would let a runtime-DSN holder authenticate as the owner, who is exempt from every policy); this variable is not used there. |
| `APP_MIGRATION_DATABASE_URL` | No | `postgresql://agent:aiq_dev@postgres:5432/app` | unset | Owner credential, set only on the workload that runs `drizzle-kit migrate`. DDL needs the schema owner, and a data backfill run as `app_rw` would silently update zero rows. `drizzle.config.ts` prefers this and falls back to `APP_DATABASE_URL`. |
| `DB_POOL_MAX` | No | `10` | `10` | Max PostgreSQL connections the BFF connection pool holds open. Bounds resource use so connection acquisition fails fast under load instead of piling requests up behind a saturated/unreachable database. Invalid/non-positive values fall back to `10`. |
| `NAT_JOB_STORE_DB_URL` | No (SQLite fallback) | `postgresql+asyncpg://agent:aiq_dev@postgres:5432/jobs` | `sqlite+aiosqlite:///./jobs.db` | Agent-runtime job store URL. PostgreSQL for Docker, SQLite for local dev. |
| `CHECKPOINT_DB` | No (SQLite fallback) | `postgresql://agent:aiq_dev@postgres:5432/checkpoints` | `./checkpoints.db` | LangGraph conversation checkpoint database, and the LangGraph store behind the chat working directory (the per-conversation drafts `write_file`/`edit_file` produce). PostgreSQL for Docker, SQLite for local dev — a non-Postgres value keeps the checkpointer on SQLite and puts the working directory in memory, so drafts do not survive a restart of the agent process. |
| `SUMMARY_DB` | No (SQLite fallback) | `postgresql+psycopg://agent:aiq_dev@postgres:5432/jobs` | `sqlite+aiosqlite:///./summaries.db` | Document summaries database. Pointed at `jobs` in Docker to share the database. |

---

## SeaweedFS / Object Storage

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `SEAWEED_ENDPOINT` | Yes (Docker) | `http://seaweedfs:8333` (compose), `http://localhost:8333` (local) | S3-compatible endpoint URL. In Docker this references the seaweedfs service. The backend tier reads it for the base corpus and for its object-store URL gate (below). The web app holds no object store client: every byte it stores or hands out goes through the file service (`FILES_URL`), which has its own `FILES_S3_*` settings. |
| `SEAWEED_PUBLIC_ENDPOINT` | No (falls back to `SEAWEED_ENDPOINT`) | `http://localhost:8333` (compose dev) | Browser-reachable SeaweedFS endpoint. Consumed by the backend tier: its object-store URL gate (`agent_host.object_store_url`) trusts exactly the origins (scheme, host and port) of `SEAWEED_ENDPOINT` and `SEAWEED_PUBLIC_ENDPOINT`, and refuses any other presigned URL it is handed with 422. The web app signs nothing against it any more: a document's download link is signed by the file service. |
| `SEAWEED_ACCESS_KEY` | Yes | `seaweedadmin` | SeaweedFS access key. Change in production. |
| `SEAWEED_SECRET_KEY` | Yes | `seaweedadmin` | SeaweedFS secret key. Change in production. |
| `SEAWEED_BUCKET` | Yes | `grid-documents` | S3 bucket name for document storage. Created by `seaweedfs-init`. |
| `SEAWEED_PRESIGNED_URL_TTL_SECONDS` | No | `600` | Lifetime of a document's download link, which the web app asks the file service to sign (10 minutes; `downloadLinkSeconds` in `apps/workspace/bff/documents/document-delivery.ts`). |
| `SEAWEED_READONLY_ACCESS_KEY` | No | `grid-backend-read` in Compose | Access key of the READ-ONLY identity the agent tier uses. The tier reads one thing from the object store itself, the base corpus (`agent.corpus_store`, the objects `base-corpus/<file name>`), and only ever calls `get_object`, so the identity is granted `Read` on the documents bucket and nothing else: no tenant bucket, and not `List`, which would turn a leaked read credential into a map of the bucket. An office's documents reach the tier through the file service (`FILES_URL`). `aiq-agent` and (through `extends`) `agent-worker` carry this instead of `SEAWEED_ACCESS_KEY`, which holds Write and Tagging on every document bucket. On Kubernetes set via `grid-oib:seaweedfsBackendReadAccessKey`. |
| `SEAWEED_READONLY_SECRET_KEY` | No | a distinct value in Compose | Secret key for the identity above. Must differ from `SEAWEED_SECRET_KEY`; the Pulumi stack refuses a shared value. |

---

## Backend Configuration

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `BACKEND_CONFIG` | Yes | `/app/configs/config_oib_openrouter.yml` | Path to the workflow YAML config file inside the container. The compose stack mounts `configs/` at `/app/configs`. |
| `CONFIG_FILE` | No | `/app/configs/config_oib_openrouter.yml` | The workflow config inside the backend container. Compose sets it from `BACKEND_CONFIG`, Pulumi from `backend.configFile`. The web roles' entrypoint (`apps/agent-host/start_web.py`) exports it as `NAT_CONFIG_FILE`; the ingest worker reads it first, then `NAT_CONFIG_FILE`, then the default. |
| `NAT_CONFIG_FILE` | No | (set by `apps/agent-host/start_web.py` from `CONFIG_FILE`) | The config the runtime's FastAPI app loads. A research job records it at submit (`jobs/submit.py`) as the config its worker runs; the ingest worker falls back to it when `CONFIG_FILE` is unset. Not set by hand. |
| `NAT_FASTAPI_LOG_LEVEL` | No | `20` | Python logging level a research job runs at, recorded at submit (`jobs/submit.py`): 10 DEBUG, 20 INFO, 30 WARNING. |
| `QDRANT_URL` | Yes | (unset) | REST URL of the Qdrant cluster, the one vector store (ADR-0115): every chunk is written to and read from it, and a process without it fails its first knowledge-layer call. Kubernetes: `http://qdrant.<namespace>.svc.cluster.local:6333`, the ClusterIP Service in front of every peer (gRPC on 6334 behind the same name), set on every backend tier, and reachable only from those through the `allow-app-to-qdrant` NetworkPolicy. Compose: `http://qdrant:6333`. Tests that need a store read `QDRANT_TEST_URL` instead (skipped locally without it, failing on CI). aiq-agent, aiq-api, agent-worker, ingest-worker. |
| `QDRANT_API_KEY` | With `QDRANT_URL` | (unset) | Qdrant's read-write API key (`service.api_key`), sent as the `api-key` header. Open-source Qdrant answers anyone without one. Kubernetes: from `grid-oib:qdrantApiKey`, in the `grid-secrets` Secret (`secretKeyRef`); the same value is in the `qdrant-credentials` Secret the peers read. The read-only key (`grid-oib:qdrantReadOnlyApiKey`) is configured on the server but not handed to the backend: every tier that holds this key reaches a write path today, so there is no read-only tier to give it to (`docs/architecture/qdrant-retrieval-design.md` §12 says what would have to change). During a key rotation the peers also accept `QDRANT__SERVICE__ALT_API_KEY` (below). aiq-agent, aiq-api, agent-worker, ingest-worker. |
| `QDRANT_SHARD_NUMBER` | No | `1` | Shards of the tenant collection (`piloti_office`), fixed when the backend first creates it: open-source Qdrant cannot reshard, so a cluster grows by moving shards and a different count means a new collection and an alias switch (`docs/architecture/qdrant-retrieval-design.md` §9). The corpus collection always has one. Kubernetes sets `6` when `grid-oib:qdrantReplicas` is above 1. Read in `knowledge_layer/vector_store/config.py`. |
| `QDRANT_REPLICATION_FACTOR` | No | `1` | Replicas per shard, also fixed at creation. The write consistency factor is always `1`, whatever this says: a write is acknowledged once one replica has it, and the other becomes durable when Qdrant re-syncs it from the WAL after its peer returns. So with `2`, a lost peer (a rollout, a node drain) keeps reads, writes and the Raft quorum; losing the acknowledging peer for good before the re-sync loses the write, and the snapshots to SeaweedFS (and a re-ingest of the affected files) are the net behind that. The backend retries a transient write failure (connection, timeout, 5xx) three times with 0.2/0.8/2 s backoff, never a 4xx (`knowledge_layer/vector_store/store.py`). A self-hosted cluster does not re-replicate after a node loss by itself. Kubernetes sets `2` when `grid-oib:qdrantReplicas` is above 1. |
| `RETRIEVER_TOP_K` | No | `10` | Default number of chunks a retrieval returns when a caller names no `top_k`. |
| `DEV_ENV` | No | (unset) | `cli` makes a tool-unavailable answer name the missing tools and keys instead of the generic message, for local development (`deploy/.env.example` sets it). Any other value keeps the generic message; the details are logged at WARNING either way (`common/tool_validation.py`). Never set it on a deployment people use. |
| `AGENT_VERBOSE` | No | `false` | Verbose agent/callback logging (`1`/`true`/`yes` enable). Diagnostic only. |
| `INGEST_WAIT_SECONDS` | No | `20` | How long a chat turn holds for a file attached to this conversation that is still being indexed, polling once a second, before answering with the inventory's "still being read" note instead. Files still being read on the project or the office library never hold the turn; they are only named to the model. `0` disables the hold. The live status line says the turn is waiting. |
| `AVAILABLE_DOCUMENTS_MAX` | No | `50` | Caps how many documents are listed in the agent's `available_documents` prompt block. User-shelf files (Bürobibliothek / Projekt / session) are kept first so the OIB corpus cannot evict them; within a shelf the cut is filename-sorted and deterministic. `0`/negative disables the cap. |
| `EXTRACT_TABLES` | No | `true` (set `false` to disable) | Adds a PDF's uncaptioned tables to the index as `[TABLE from page N]` chunks; off, they stay garbled inside the page text. Captioned tables (a „Tabelle 3“ with its caption) are always read as tables and indexed, whatever this says; the extra pass skips any table the captioned pass already took. Only `false`/`0`/`no`/`off` switch it off; no deployment sets it. |
| `EXTRACT_IMAGES` | No | `true` (set `false` to disable) | Extraction of **embedded raster images** (image XObjects) from PDFs for VLM captioning, so a photo inside a plan set is findable and can be shown with `look`. For a document the BFF dispatched (project/Archiv/session upload, i.e. one with a `document_id`) each extracted raster is also stored beside the file as `_img/<index>.jpg` through the BFF presign route, at most `MAX_STORED_IMAGES_PER_DOCUMENT` (64) per document; the caption chunk records `image_key` and the tool can show the image itself instead of the page. Needs `FRONTEND_INTERNAL_URL` + `INTERNAL_API_TOKEN` on the aiq-agent tier; without them captions are kept and rasters dropped, as before. Does NOT capture vector CAD drawings — see `RENDER_VISUAL_PAGES`. A page rendered whole as a visual page contributes no embedded rasters (the render already covers them, so each page is analysed once), and at most `MAX_IMAGES_PER_DOCUMENT` rasters per PDF are analysed. Only `false`/`0`/`no`/`off` switch it off; no deployment sets it. |
| `EXTRACT_CHARTS` | No | `true` (set `false` to disable) | A visual the VLM types as a chart is indexed as a `chart` chunk. Off, the same chart is indexed as an `image` chunk rather than dropped (the analysis is already paid for). With `EXTRACT_IMAGES=false` and this on, embedded rasters are still analysed and only charts are kept. Only `false`/`0`/`no`/`off` switch it off; no deployment sets it. |
| `MAX_IMAGES_PER_DOCUMENT` | No | `64` | Most embedded rasters per PDF sent to the VLM, each a paid call. Past it the largest (by pixel area) are kept, since the small rasters that pass the icon filter are stamps and logos; the number left out is recorded on the file's ingest job status as `file_details[].metadata.images_over_cap` and logged. 64 matches the BFF's `MAX_STORED_IMAGES_PER_DOCUMENT`, so every analysed raster can also be stored. `0` analyses none. Rendered visual pages have their own cap, `MAX_RENDERED_PAGES`. |
| `MAX_IMAGE_PIXELS` | No | `268435456` | Refuse an embedded raster with more pixels than this, decided from its metadata (`get_px_size`) before a single bitmap is allocated. pypdfium2 has no reduced-scale decode for an embedded image (`PdfImage.get_bitmap()` takes no scale), so `width x height` is the only bound on one decode's allocation, about 4 bytes a pixel (≈1 GiB at the default). The default, 256 MP, admits every realistic architectural scan — A0 at 300 dpi ≈ 139.5 MP, A0 at 400 dpi ≈ 248 MP, A2 at 600 dpi ≈ 139 MP — and refuses only the pathological: A0 at 600 dpi ≈ 558 MP, a 20000x20000 px raster ≈ 400 MP. A raster refused here is counted on the file's ingest job status as `file_details[].metadata.images_over_pixel_budget` and logged with its page, index and pixel size; the page keeps its text layer (a raster-only page is a scan and is transcribed instead, under `MAX_OCR_PAGES`). `0` refuses every embedded raster. Kubernetes: Pulumi `ingestWorkerMaxImagePixels`. |
| `RENDER_VISUAL_PAGES` | No | `true` | Render **text-sparse / vector-heavy PDF pages** to a full-page image and VLM-caption them (captures architectural/CAD drawings — vector plans, sections, elevations, perspectives — that carry almost no extractable text and no embedded raster image, so text and image extraction both miss them). Effective only when a VLM key resolves (`VLM_API_KEY`); fires only on pages the heuristic flags as visual, so ordinary text PDFs cost nothing extra. The rendered-page description also feeds the document summary for such PDFs, so the summary describes the drawing (type + scale) instead of a watermark. It does not govern transcription of scanned or garbled pages: `MAX_OCR_PAGES=0` stops that. |
| `PAGE_RENDER_MAX_DIM` | No | `2048` | Long-edge target (px) for a full-page render before it is sent to the VLM. ~2048px keeps linework, room labels and scale bars legible while staying at/below current VLM vision-encoder caps (higher just gets downsampled provider-side). Scale is computed per page from its point size, so A0 and A4 sheets both land near this target. |
| `VISUAL_PAGE_MIN_TEXT_CHARS` | No | `200` | Page triage (`page_triage.classify_page`): a PDF page with less watermark-stripped text than this is "text-low". A text-low page whose largest raster covers at least half of it is a **scan** and is transcribed (see `MAX_OCR_PAGES`); one with any real linework (20 or more paths) or a picture is a **drawing**, so a simple sketch is described too; a practically empty one stays text. A text layer that decodes to `(cid:n)` runs or mojibake is **garbled** and transcribed whatever its length. |
| `VISUAL_PAGE_MIN_PATHS` | No | `300` | Tells a CAD sheet from a text page with a broken font: a page whose text layer is garbled and that carries at least this many vector paths is analysed as a drawing rather than transcribed. It does not decide whether a text-low page is a drawing (any real linework does), and a table-ruled page with plenty of text stays text however many cell borders it has. |
| `MAX_RENDERED_PAGES` | No | `20` | Most **drawing** pages per document rendered for the drawing analysis, bounding VLM cost/latency on large plan sets. Pages past it are counted on the file's ingest job status (`file_details[].metadata.drawing_pages_over_cap`) and logged; their text layer is still indexed. Scanned and garbled pages are not under this cap. |
| `MAX_OCR_PAGES` | No | `500` | Most scanned or garbled PDF pages per document transcribed by the vision model (about $0.0007 a page with the default model, measured 2026-09). Pages past it are counted as `file_details[].metadata.pages_over_ocr_cap`, beside `pages_transcribed` and `pages_transcription_failed`; without a vision key the count is `pages_not_transcribed_no_vlm`, and a PDF with no other text fails `vlm_not_configured`. A garbled page left untranscribed keeps its non-`(cid:n)` text and is counted as `pages_garbled_text_kept`. `0` transcribes none: it is the OCR switch, independent of `RENDER_VISUAL_PAGES`. |
| `PDF_PAGE_MAX_OBJECTS` | No | `50000` | Page objects (paths, text runs, rasters, counted by PDFium's `FPDFPage_CountObjects`) past which a PDF page's text is read by PDFium instead of pdfplumber. pdfplumber builds a Python dict per vector path and runs its table finder over every edge, measured at about 4 KiB and 0.1 ms per object: one CAD sheet of 500 000 paths took 2.6 GiB and 53 s for its title block, 0.4 GiB and 1 s under the ceiling. A page over it keeps its text, without captioned tables, uncaptioned tables or line styles, and is counted as `file_details[].metadata.pages_read_without_layout`; drawing triage and rendering are unchanged. `0` lifts the ceiling. |
| `HYBRID_RETRIEVAL` | No | `true` | Enable **hybrid lexical + vector retrieval** (ADR-0039): German BM25 and an exact-term phrase channel per selective technical token (the shared `extract_exact_terms` utility) beside the dense one, fused in Qdrant by reciprocal rank fusion (k=60). Fixes exact-keyword misses without re-embedding. `false`/`0`/`no`/`off` disables it (dense retrieval only). Fail-open. Backend (aiq-agent) service. |
| `DROP_OCR_NOISE` | No | `false` | Leave **OCR debris** out of `knowledge_search`'s ranked pool: a text passage whose glyphs sit mostly on debris lines of a scanned drawing's text layer (rotated labels one glyph group per line, spaced capitals one letter per token) or whose text is garbled (`chunk_noise.judge_text`), dropped before the reranker and the per-document cap so its slot goes to a real passage. Drawing, chart, image and table passages are never judged, and `match="exact"`/`"regex"` are never filtered. The result says how many were left out; the `retrieve.knowledge_search` span carries `dropped_as_noise`. `true`/`1`/`yes`/`on` enables it; the `drop_ocr_noise` config field overrides it. Off until the answer suite has measured it. Backend (aiq-agent) service. |
| `VIEW_IMAGES_ENABLED` | No | `true` | Enable the `look` tool (ADR-0039, ADR-0128): returns a knowledge visual as a **multimodal image block during a research turn**, so the model can see plans/drawings at answer time — not only at ingestion. A whole page of an office's document, an Office file's included, is the picture the file service draws (`GET /v1/files/{id}/pages/{number}/picture`, long edge `PAGE_RENDER_MAX_DIM`); a region is cut here from the file's PDF form (`GET /v1/files/{id}/bytes?form=pdf`, pypdfium2 → JPEG); an uploaded image (PNG/JPG) is its own bytes; a base-corpus PDF is rendered from this replica's cache of the corpus. Capped at `MAX_IMAGE_VIEWS_PER_TURN` (6, `packages/agent/src/agent/common/image_view_budget.py`) calls per turn; past that the tool answers with a text block. An office's document needs `FRONTEND_INTERNAL_URL` + `INTERNAL_API_TOKEN` (the BFF says which file it is) and `FILES_URL`; a base-corpus-only deployment works without them. Effective only when a VLM key resolves (`VLM_API_KEY`); every failure path degrades to a text-only explanation block. `false`/`0`/`no`/`off` disables the tool. Backend (aiq-agent) service. |
| `FILES_URL` | Yes, to read an office's documents while answering | `http://files:8700` in Compose; Pulumi sets it on `chat`, `api` and `agent-worker` when `grid-oib:filesEnabled` | Base URL of the file service (`apps/files`). Every read of an office's document by a Python process that answers goes through it (`agent.common.file_service`): the bytes of a file and its PDF form, its page text, a page's picture. Each request carries `INTERNAL_API_TOKEN` as `x-internal-token` and the turn's organisation as `x-organization-id`; the BFF's `GET /api/internal/document-file` says which file a document is. Unset, such a read fails and the tool says it could not read the file; nothing falls back to the object store. |
| `INGEST_EMBED_CACHE_TTL_SECONDS` | No | `2592000` | Seconds an ingest's chunk embedding stays on the shared cache (Dragonfly, `agent.common.cache`), keyed by the embedder's fingerprint (model and endpoint) and the hash of the text it embeds (`ingest/chunk_identity.py`), so a retried or re-read file embeds only the chunks whose text changed. Stored as float32, the precision a Qdrant point holds: about 12 KiB a chunk at 3072 dimensions. Default 30 days, like the vision cache; `0` turns it off. |
| `INGEST_PARSED_MAX_BYTES` | No | `33554432` | Largest parsed document (one PDF version's text pages, triage verdicts and tables, as JSON) the ingest stores as `_text/parsed.json` beside the version, for a retry of the same bytes to read back instead of running the text and table passes again (`ingest/parsed_store.py`). Larger is not stored, and logged; one read back over it is ignored. `0` turns the store off. Needs `FRONTEND_INTERNAL_URL`, `INTERNAL_API_TOKEN` and the read-only `SEAWEED_*` credential, like the stored page text. |
| `INGEST_PAGE_READ_PARALLELISM` | No | `16` | Threads one file's page reads share (`ingest/page_reads.py`): its scan transcriptions and its drawing, image and raster analyses stream through one pool, with no batch barrier, so an OCR page and a drawing page are read at once. It bounds a file's threads and the rendered pages it holds (twice this many); the calls the provider sees are capped by `VLM_FLEET_CONCURRENCY`. Replaces `VLM_BATCH_WORKERS` (4, vision only), which is no longer read. Kubernetes: Pulumi `ingestPageReadParallelism`; the plan fails when it is above `vlmFleetConcurrency`. |
| `VLM_SECOND_PASS_DELAY_SECONDS` | No | `10` | Seconds the vision batch (`enrich_vlm_batch`) waits before it reads the pages and images that failed once more. A failed reply is never cached, so the second pass asks the model again; an item that fails twice is skipped and counted in the file's coverage (`vision_failed`). A negative value turns the second pass off. |
| `VLM_TIMEOUT_SECONDS` | No | `180` | Per-request timeout on the VLM OpenAI client (both image and drawing call sites), with a single retry — so a hung request is bounded to ~2×, and one caption to ~3× (the truncation retry adds at most one more request, with SDK retries disabled). Previously SDK defaults (≈600s × 2 retries) let one hung provider park an ingest worker for ~20 minutes. Clamped to ≥ 1s, so a misconfigured `0` cannot fail every caption instantly and silently disable captioning. |
| `EMBED_TIMEOUT_SECONDS` | No | `60` | Per-request timeout on the INGESTION embeddings client, with two retries; queries use `QUERY_EMBED_TIMEOUT_SECONDS`. The client's own defaults were 120s and five retries, so a hung embeddings endpoint could hold a chat turn for ten minutes; now the retrieval fails open after at most three bounded attempts like every other retrieval step. |
| `QUERY_EMBED_TIMEOUT_SECONDS` | No | `3` | Per-request timeout on the query embeddings a chat turn waits on, with two retries. A query embeds one short text (0.66 s median, 8.5 s p99 measured); bounding it tightly and retrying turns an 11 s tail request into about 4 s. |
| `EMBED_BATCH_SIZE` | No | `64` | Texts per embedding HTTP call (`NVIDIAEmbedding.embed_batch_size`, ingestor and retriever alike). The llama-index default of 10 serialized ~50 round-trips for a 500-chunk document on the ingest worker. |
| `VLM_MODEL` | No | `openai/gpt-6-luna` | VLM model for vision-language tasks (image captioning during ingestion). |
| `OCR_MODEL` | No | (the VLM model) | Model that transcribes scanned and garbled PDF pages, on the VLM's endpoint and key (`resolve_vlm_credential`, BYOK included). Unset, `VLM_MODEL` transcribes. An org's `ingest_vlm` override wins over both. |
| `VLM_BASE_URL` | No | `https://openrouter.ai/api/v1` | Base URL for the VLM API. Drives provider inference for the VLM key (the default resolves `OPENROUTER_API_KEY`). |
| `VLM_API_KEY` | No | the provider key inferred from `VLM_BASE_URL` | Explicit VLM key override. Resolution chain: org **BYOK** (for per-project/Archiv uploads — `/v1/ingest` forwards `x-grid-organization-id`) → `VLM_API_KEY` → provider inference from the base URL. This one resolver (`resolve_vlm_credential`) is the single source of truth both ingestion and the `vlm_available` capability bit consult; an org's `ingest_vlm` runtime model override is applied on top (see `docs/architecture/org-model-configuration.md`). |
| `EMBED_API_KEY` | No | the provider key inferred from `EMBED_BASE_URL` | Explicit embeddings key override (read by the adapter). Chain: `EMBED_API_KEY` → provider inference. Inference only selects the key for the configured base URL; it never changes the base URL (embeddings need an embeddings-capable endpoint). |
| `EMBED_MODEL` | No | `openai/text-embedding-3-large` | Embedding model id. Keep it stable across redeploys: stored vectors are only comparable to query vectors from the same model. |
| `INGEST_MAX_WORKERS` | No | `2` | Ingestion jobs one process runs at once: the slots of one ingest-worker replica's Hatchet worker (Pulumi `ingestWorkerConcurrency`), and a backend pod's own pool for the jobs only it can run (local files). Fairness between organisations is the `ingest-document` workflow's concurrency in Hatchet (ADR-0150). |
| `PROCESS_ROLE` | **Yes** | none | What the backend container runs (`apps/agent-host/entrypoint.py`, ADR-0082). `chat`: the chat WebSocket (the only route a turn runs through) and the chat-occupancy route KEDA reads, and it drains running chat turns at shutdown. `api`: every other HTTP route (knowledge, jobs and their SSE streams, the LLM utilities, admin, housekeeping) and it closes its SSE streams at shutdown. Both answer `/health`. `worker`: the DB-claimed research worker (ADR-0021). `ingest-worker`: the Hatchet worker of the `ingest-document` workflow (ADR-0076, ADR-0150). There is no default and `web` no longer exists: an unset or unknown value stops the container (and a `chat`/`api` process) at start. Set by Pulumi and Compose per service; `nat serve` needs it set too. |
| `JOB_INFO_DELETE_GRACE_SECONDS` | No | `604800` | How long an expired, terminal research job's `job_info`, `job_access` and `job_events` rows are kept before the event cleanup deletes them. The newest finished job is always kept. |
| `CHAT_CHECKPOINT_RETENTION_SECONDS` | No | `1209600` | How long a chat thread's checkpoints in `CHECKPOINT_DB` are kept after its last turn before the checkpoint reaper deletes them. |
| `CHAT_CONTEXT_LAYOUT` | No | `conversation` | Where a chat turn's context sits in the request (ADR-0177, the chat agent's `context_layout.py`). `conversation`: what the project and the office set once after the system prompt, the same bytes on every turn, and only the turn's own note before the question, so the provider's prompt cache holds the project context across turns and conversations. `turn`: one turn-context message right before the newest question, the layout before; the rollback. Backend (chat). |
| `INGEST_MAX_PER_ORG` | No | `0` | Most ingestion jobs one organisation may have running **across the whole fleet**: the `max_runs` of the tenant-scoped `ingest-org` concurrency limit both ingest workflows (`ingest-document`, `ingest-document-heavy`) share in Hatchet, keyed on the organisation with `GROUP_ROUND_ROBIN` (ADR-0150). `0` is the default of 16, the prod fleet's document slots, so an office alone may still use every worker. Pulumi `ingestMaxPerOrg`. |
| `INGEST_MAX_JOB_SECONDS` | No | `7200` | The longest one attempt of an ingestion job may run: the `execution_timeout` of the `index` step of the `ingest-document` workflow. Past it Hatchet cancels the attempt, the job stops at its next check, and the next attempt starts (two ordinary retries; ten more are kept for waits on the provider's in-flight credits); the last ordinary one settles the job `failed: interrupted`. Unset, not a number or below 1 is the default. |
| `INGEST_HEAVY_FILE_BYTES` | No | `41943040` (40 MiB) | Where the API tier sends a job whose original is at least this many bytes (the BFF states the size as `byte_size` on `/v1/ingest`): to the `ingest-document-heavy` workflow, which only the high-memory pool (`INGEST_WORKER_POOL=highmem`) runs. `0` sends everything to `ingest-document`; so does a job whose size is unknown. Set on the tiers that dispatch (`chat`, `api`, and the ingest workers, which re-dispatch at the cutover). Why 40 MiB: the standard pod holds two files in 6Gi; the largest files measured there were 26 to 29 MB plan sets, which once crossed 12 GiB and since the one-page text pass fit ([`ingest-memory-runbook.md`](ingest-memory-runbook.md)); the band from 40 MiB up to the 100 MB upload cap (`FILE_UPLOAD_MAX_SIZE_MB`) has no measurement on the standard pool, so it reads on a 12Gi pod with the worker to itself. Revisit with the `[ingest-mem]` lines. Kubernetes: Pulumi `ingestHeavyFileBytes`, `0` when the heavy pool is off; Compose sets `0` (one ingest worker). |
| `INGEST_WORKER_POOL` | No | `standard` | Which ingest workflow this ingest worker serves: `standard` (`ingest-document`, worker label `pool=standard`) or `highmem` (`ingest-document-heavy`, label `pool=highmem`, which that workflow's `index` requires). Kubernetes: `highmem` on `ingest-worker-heavy` only. |
| `INGEST_HEAVY_WORKER_SLOTS` | No | `1` | A high-memory ingest worker's Hatchet slots, and the `slot_cost` of the heavy `index` step, so one heavy file holds the whole worker. Read when the heavy workflow is registered, on the `ingest-worker-heavy` pods. Kubernetes: Pulumi `ingestWorkerHeavyConcurrency`. |
| `INGEST_PAGE_FIRST_LOOK` | No | `off` | **Leave `off` until the answer suite has run** (`task be:eval:answer-suite`, before and after, report in the PR): it changes what a page is read as, so what the index holds and an answer cites. `on`: a drawing page that holds only a photo, a logo or nothing (no linework, little text, `knowledge_layer/ingest/first_look.py`) is read by `INGEST_FIRST_LOOK_MODEL` instead of the full vision model. Takes effect once `adapter.py` calls `first_look.enrich` at its vision stage (the call site is in that module's docstring). |
| `INGEST_FIRST_LOOK_MODEL` | No | `openai/gpt-6-luna` | The cheaper vision model of `INGEST_PAGE_FIRST_LOOK`, on the vision endpoint and key, pinned to zero data retention (a platform choice, `openrouter.PLATFORM_FIXED`). The default is the cheapest image-capable model `configs/` names, which today is the only one, the vision model itself, so the first look saves nothing until a cheaper model with a zero-data-retention endpoint is named here. |
| `FOLDER_CARDS_MONTHLY_TOKENS` | No | `2000000` | Operator tuning for written folder cards (ADR-0127), which an organization has through the WorkOS flag `folder-cards` (off by default; there is no environment switch). Tokens the folder card builder may spend per organisation and calendar month (`folder_card_usage`). Over it, a changed folder's card is marked `stale` and nothing is built until the next month or a raised cap. `0` builds nothing. |
| `KEYED_LOCK_TIMEOUT_SECONDS` | No | `900` | The longest a `keyed_lock` (`agent/knowledge/leader_lock.py`) waits for another holder of the same key, such as an ingest replacing a document's previous version or the OIB sync cycle, before the attempt fails and the claim queue retries it. Bounds the wait on a session that died without closing TCP and still holds the lock. Must exceed the longest a live holder keeps one, a file's ingestion. `0` for no limit. |
| `BOOT_RETRY_BUDGET_SECONDS` | No | `180` | How long a process keeps retrying its boot-time calls to Postgres and Hatchet while they are unreachable (`agent/common/boot_retry.py`): the checkpointer setup, the api's job tables, the ingest worker's credit rate limit and each worker's workflow registration. Backoff starts at 1 s and doubles to 15 s, with jitter; each retry logs a warning. Only connection-class errors are retried (refused, unreachable, DNS, timeouts, Postgres starting up or shutting down, gRPC `UNAVAILABLE`/`DEADLINE_EXCEEDED`); anything else stops the boot at once. Keep it below every backend startup probe (600 s), or Kubernetes restarts a pod that is still waiting. `0` disables the retry. |
| `VLM_FLEET_CONCURRENCY` | No | `32` | Vision-model calls in flight across **every** ingest process at once, a Dragonfly lease pool (`common/lease_slots.py`); a call waits for a slot. The provider sees this number, not the worker count, so scaling the ingest tier out queues calls instead of producing 429s. 0 disables; fails open without Dragonfly. Every vision call also holds a slot in its model's own limiter pool (`PROVIDER_MODEL_LIMIT_CEILING`), so keep this at or below it. Kubernetes: Pulumi `vlmFleetConcurrency`; the deploy fails when the ingest tier reads more documents at once (`ingestWorkerMaxReplicas` × `ingestWorkerConcurrency`) than it has slots, when one file's `INGEST_PAGE_READ_PARALLELISM` is above it, or when it is above `PROVIDER_LIMIT_CEILING` or `PROVIDER_MODEL_LIMIT_CEILING`. |
| `VLM_RATE_LIMIT_RETRIES` | No | `4` | Retries of a vision call the provider rate-limited (HTTP 429), honouring `Retry-After` or backing off 2, 4, 8 … s, waiting outside its fleet slot. An in-flight-credit 402 is waited out too, bounded by 60 s from the first attempt (`vision_calls.CREDIT_WAIT_BUDGET_SECONDS`), not by this count. |
| `PROVIDER_LIMITER` | No | `on` | The fleet-wide model-call limiter (ADR-0081, `common/provider_limiter.py`): every chat, research, ingestion and embedding call to OpenRouter holds one slot of a Dragonfly pool, served `chat` before `interactive` before `research` before `bulk`. `off` lets every call through. It also lets every call through, by design, whenever Dragonfly is unavailable. |
| `PROVIDER_LIMIT_CEILING` | No | `128` | Model calls in flight across the whole fleet while the provider is not rate-limiting: where the key-wide adaptive limit starts and the most it recovers to. Size it above the sum of the work that may run at once, so it only bites when the provider does. Kubernetes: Pulumi `providerLimitCeiling`. |
| `PROVIDER_LIMIT_FLOOR` | No | `8` | The least the key-wide adaptive limit falls to however often OpenRouter itself answers 429 (a 429 with no upstream provider named). It halves once per two seconds, down to this. |
| `PROVIDER_MODEL_LIMIT_CEILING` | No | `32` | Calls in flight across the fleet to ONE model while its provider is not rate-limiting: where that model's own adaptive limit starts and the most it recovers to. A call holds a slot in the key-wide pool and in its model's pool; a 429 from an upstream provider (OpenRouter names it in the error) halves only that model's limit, and so does a 429 that cannot be classified. Kubernetes: Pulumi `providerModelLimitCeiling`. |
| `PROVIDER_MODEL_LIMIT_FLOOR` | No | `2` | The least one model's adaptive limit falls to however often its provider answers 429. |
| `PROVIDER_LIMIT_INTERVAL_SECONDS` | No | `5` | Each interval without a 429 adds one call to every adaptive limit (the key-wide one and each model's), up to its ceiling. Recovery from the floor to a ceiling of 128 therefore takes about ten minutes. |
| `FILE_TRACKING_RETENTION_SECONDS` | No | `86400` (24h) | How long a finished job's row in the shared `ingest_jobs` table is kept before it is pruned (hourly, by every ingestor's heartbeat). The row is the only record of a file that failed, so the file drops off the listing with it; SUCCESS files stay listed, read from the chunks in Qdrant. A job that is live, or that the durable queue still holds, is never pruned. |
| `MAX_ACTIVE_JOBS_PER_ORG` | No | `3` | Max async research jobs one organization runs AT ONCE, so one tenant cannot occupy the whole cluster. It is the `research-run` task's concurrency cap per organization (`GROUP_ROUND_ROBIN` on `input.organization_id`), declared by the research worker: a job over it waits on Hatchet (ADR-0079, ADR-0150). `0` disables. |
| `MAX_QUEUED_JOBS_PER_ORG` | No | `50` | Max research jobs one organization may have WAITING to start (`submitted` in `job_info`). Past it a submit is refused with 429 (+Retry-After): abuse protection against a runaway caller, and the only 429 left, because capacity itself makes a job wait. A scheduled task past it is recorded as `skipped`. `0` disables the bound. |
| `MAX_ACTIVE_TURNS` | No | `24` | Admission control for INTERACTIVE chat turns (ADR-0040 L3): max turns running concurrently across all orgs. A separate pool from the research queue on purpose — that partition is what stops background deep research from starving chat, and vice versa. Past the cap a turn answers with a friendly "busy, try again" message rather than queueing. `0` disables. It is the only concurrency gate on chat turns: the chat socket's session manager in the runtime runs with `max_concurrency=0`, because the runtime's default semaphore (8 per replica, held for the whole run, a HITL wait included) queued the ninth turn silently behind its heartbeat. |
| `MAX_ACTIVE_TURNS_PER_ORG` | No | `6` | Max concurrent interactive chat turns per organization. Without it, one shared conversation with ten members answering at once starts ten multi-agent runs and only the euro budget (ADR-0015) ever says no — after the money is spent. `0` disables. |
| `TURN_LEASE_SECONDS` | No | `120` | How long an admission slot survives without its turn renewing it. A running turn renews every third of the lease (`turn_admission.admit_turn_async`), so this bounds only how long a replica killed mid-turn keeps its slots, not how long a turn may run. A turn that ended gives its slots back at once, even when its workflow's teardown still runs (`agent_host/workflow_stream.py`): before that, such a teardown renewed them for as long as it lived. Leases rather than a counter: a killed replica would otherwise leak its slot forever and shrink the pool permanently. Was `900`, taken once and never renewed, which a 40-minute deep-research turn outlived and the pool then over-admitted. |
| `CHAT_RUNNING_TTL_SECONDS` | No | `12` | How long a conversation's running-turn marker (`conv:<id>:running`, ADR-0080) survives without its owner renewing it. The owner renews every quarter of this while its turn runs and deletes the marker when the turn ends. It bounds two things in opposite directions. How long a newer question waits behind a replica that died mid-turn (up to this value, so it must stay under `CHAT_SUPERSEDE_WAIT_SECONDS`, which stays under the client's 15 s acknowledgement bound). And, with `CHAT_AFFINITY` off, how long a Dragonfly blip the owner survives: it stops writing and cancels its turn once a successful renewal is older than this minus a fixed 4 s margin (one guarded write, 3 s, plus 1 s), so a blip shorter than this value minus 6 s is always ridden out (a failed renewal is retried every second, outside the bus's fail-fast window) and a longer one may end the answer. Must be above 4; the backend refuses to start with affinity off otherwise. With affinity on nothing is fenced and this bounds only the dead-owner wait. |
| `CHAT_SUPERSEDE_WAIT_SECONDS` | No | `13.5` | How long a newer question waits for the conversation's running turn to stop (and its marker to clear) before it is refused as "still finishing the previous answer", never run beside it. Keep it above `CHAT_RUNNING_TTL_SECONDS`, so a replica that died mid-turn never costs a refusal, and under the client's 15 s acknowledgement bound (`RUN_STARTED` follows the wait). Only used while the conversation bus spans replicas. |
| `CHAT_DRAIN_SECONDS` | No | `2700` | How long a terminating `chat` replica (`aiq-agent`) waits for the chat turns it runs before it cancels them (each ends with a cancelled terminal and is persisted). It must fit inside the pod's grace period and, to lose no turn, cover `CHAT_TURN_DEADLINE_SECONDS`. Pulumi derives the grace period from `backendDrainSeconds`, the value it sets here. After the turns, the drain waits up to 30 s more for what follows their terminals (the answer row, a headless caller's outcome notice), inside the grace period's 60 s slack. |
| `CHAT_AFFINITY` | No | `1` (on) | Whether the BFF pins each conversation to one `aiq-agent` replica by a hash of its id (ADR-0028). **On by default**: routing is the hash and the replica count is static. Set to `0` on the BFF and the backend together (Pulumi: `chatAffinity: false`) and sockets go to the load-balanced Service while the conversation bus decides which replica runs each turn (ADR-0080), which is what lets KEDA scale the tier. The backend reads it for one decision: with it on, a question that cannot be fenced on a down bus still runs; with it off, it is refused. |
| `WIRE_V2_ADDITIVE_FIELDS` | No | `on` | Whether the chat socket's frames carry the server-to-client fields the lenient-parsing release added (`STAGED_SERVER_FIELDS` in `agent_host/chat_wire.py`): the hello's `accepts` and `RUN_FINISHED.result.reasoning_effort`. It was off for that one release, while a tab opened before the deploy could still run a bundle that parsed every frame strictly. Every bundle since parses leniently, so it is on; `off` is the rollback. Off, the hello names nothing it accepts, so the page sends no `focus_region`, `reply_in_thread`, `steer` or `cancel_turn.shown`: a canvas question reaches the agent without its box, a Stop stores everything streamed so far, and the answer shows the level the asker chose (the stored row keeps the resolved level). Read per frame on the `chat` role. Planned: the flag goes once the rollback is no longer needed. See [`chat-wire-v2.md`](../design/chat-wire-v2.md#compatibility-additive-changes-are-safe). |
| `MAX_RUN_COMPLETION_TOKENS` | No | `0` (disabled) | Per-run completion (output) token ceiling for `deep_research_agent` jobs, enforced across every LLM call in the run including concurrent researcher workers (backlog T4-4, 2026-07-16). Exceeding it fails the job with an explicit budget-exceeded message rather than a generic internal error. Independent of the USD budget ledger below. |
| `RESEARCHER_RECURSION_LIMIT` | No | `100` | Per-worker LangGraph step cap for single-query researcher runnables (`RESEARCHER_RECURSION_LIMIT` in `tools/research.py`). A stuck researcher hits this and is caught by the `GraphRecursionError` → terminal unresearchable-note path instead of burning its budget or looping through plan → batch → resubmit. `0`/invalid values fall back to `100`. |
| `MAX_QUERY_SUBMISSIONS` | No | `3` | Maximum times the same query digest may be re-submitted to `run_research_batch` before it is returned as a terminal unresearchable gap instead of being run again (`MAX_QUERY_SUBMISSIONS` in `tools/research.py`). `0`/invalid values fall back to `3`. |
| `WRITER_CHAR_BUDGET` | No | `200000` | Total-character ceiling for the writer's tool-result context (`ToolResultPruningMiddleware.total_char_budget`, wired in `deep_researcher/factory.py`). When the sum of kept oversized tool results exceeds it, the oldest are truncated so the writer's context cannot grow unbounded across many research notes. `0`/invalid values fall back to `200000`. |
| `REDIS_URL` | No | unset (compose: `redis://dragonfly:6379/0`) | Redis-protocol URL of the shared cache (Dragonfly, ADR-0020). Consumed by BOTH the frontend (read-through caches, WS rate limiter) and the backend (citation-registry snapshots). Unset = per-process in-memory fallback. **On Kubernetes this URL is a SECRET**: Dragonfly requires a password there, so the value is `redis://:<url-encoded-password>@dragonfly:6379/0` and Pulumi delivers it from the `grid-secrets` Secret, never inline on a pod spec. Empty username is intentional — both clients (ioredis, redis-py) read that as "no username" and send the one-argument `AUTH <password>` that `requirepass` expects. Percent-encode the password: the documented generator is `openssl rand -base64 32`, whose `/`, `+` and `=` would otherwise break URL parsing and surface as an auth failure. The compose stack still runs Dragonfly without a password (single host, no shared network), which is why its value has no userinfo. |
| `CONVERSATION_BUS` | No | `1` (on) | The Dragonfly pub/sub conversation bus (ADR-0028) that makes the chat tier stateless — any replica serves any conversation's WebSocket (the turn's owner publishes every stamped v2 frame; the socket-holding relay subscribes; HITL answers and Stops round-trip on `conv:<id>:input`, authorised by the owner). **On by default**, using `REDIS_URL`; **fails open** to local delivery on any Redis error, so a single node behaves exactly as before. With no `REDIS_URL` it uses an in-process transport (single-process path, `attach` still replays from a bounded in-process stream). Set to `0` to opt out and fall back to conversation affinity. |
| `REALTIME_REDIS_URL` | No (tests only) | unset | Never set in a deployment. When set, `apps/workspace/bff/realtime/hub.redis.spec.ts` runs the live-channel hub (ADR-0110) against that Redis-protocol server, e.g. a local `redis-server --port 6390 --save ''`; unset, that spec is skipped. The hub itself uses `REDIS_URL`. |
| `CONV_STREAM_MAXLEN` | No | `2000` | Max frames kept per conversation in the replay stream (`conv:<id>:stream`), bounding Dragonfly memory (approximate trim). A client whose socket dropped mid-answer reads back what it missed from here (`attach{turn_id, after_seq}` on the new socket); a v2 turn is a few dozen frames, so this holds many turns. Too low and a long answer ages out before a phone comes back, and the client falls back to the persisted answer. Best-effort — the persisted answer stays source of truth. |
| `CONV_STREAM_TTL_SECONDS` | No | `3600` | Expiry of a conversation's replay stream, renewed by every frame written to it. Bounds the memory of conversations nobody comes back to. A client away longer than this cannot resume the turn and falls back to fetching the finished answer. |
| `NORMS_DIR` | No | `configs/norms` | Root of the norm catalog seed (ADR-0025 v2): `configs/norms/<country>/registry.yml` files are globbed and merged. The catalog is a flat list of verified RIS pointers plus curated prose legal notes (`binding_note`/`review_note`) and per-entry `verify` seeds; it feeds the `ris_search` short-circuit, the `ris_catalog_lookup` tool, and the catalog block in researcher prompts. At runtime the admin-managed store (same DB as `SUMMARY_DB`, seeded from this YAML on first boot, edited via `/app/platform`) takes precedence; missing/invalid data disables catalog features with a warning (fail-open). Pointers re-verified via `scripts/build_ris_catalog.py` or the admin verify endpoint. |
| `PUBLIC_SOURCES_DIR` | No | `configs/sources` | Root of the public source records (ADR-0162, `packages/public-sources`): `<territory>/<name>/source.yml` with recorded `fixtures/` beside each. Read once per process; an invalid record fails the import loudly, because a source that silently drops out is law that stops answering. The RIS adapter reads `at/ris` from here for its hosts, controllers, Bundesland parameters and document paths. The fetcher Deployment sets `/app/configs/sources`. Backend roles and `public-source-fetcher`. |
| `PUBLIC_SOURCE_FETCHER_URL` | Yes (backend roles) | _(unset)_ | The sandboxed fetcher of public sources (ADR-0162 and its 2026-11-10 amendment), e.g. `http://public-source-fetcher:8095`. Every backend role reads a public source and parses a public PDF only through it: the RIS client sends its requests to `/v1/fetch`, and `public_sources.pdf.read_pdf` posts a PDF's bytes to `/v1/extract`, so a stranger's bytes are parsed in a pod that reaches public addresses on 443 and nothing in the cluster. Unset in a backend role, a source is not read at all (`no public-source fetcher is configured`); the fetcher itself runs without it and parses in its own child process. Pulumi sets it on the chat, api and agent-worker roles in every stack; Compose defaults it to `http://public-source-fetcher:8095`. |
| `PORT` (fetcher) | No | `8095` | The `public-source-fetcher` listener (`python -m public_sources.fetcher`). |
| `CODE_RUNNER_URL` | No | _(unset)_; `http://code-runner:8080` when `grid-oib:codeRunnerEnabled` (Kubernetes) | Base URL of the code runner behind the agent's `execute` tool ([`agent-code-execution.md`](../design/agent-code-execution.md)): `POST /run` runs one module in a fresh isolate with no network. Pulumi sets it on the chat tier and `agent-worker` only, the pods that run the agent's tools; the api tier runs only the read tools and does not get it. The runner itself reads no platform variable. `codeRunnerEnabled` defaults to off, so it is unset in every stack that does not turn the runner on; CI publishes its image `code-runner`. |
| `RIS_CACHE_TTL_DAYS` | No | `7` | Days a fetched RIS full text (and a live `ris_search` result) is kept in the shared Dragonfly/Redis cache (`agent.common.cache`, ADR-0020) and served without re-hitting the RIS API — cutting repeated OGD-RIS + planner-LLM spend across turns, replicas, and restarts. Cache-only/fail-open: a miss or cache error just performs a live fetch. `0`/invalid values fall back to `7`. |
| `WS_UPGRADE_RATE_LIMIT` | No | `30` | Max WebSocket upgrades per client IP per minute at the gateway. Enforced by `rate-limiter-flexible` against the shared cache so the limit holds across replicas; fails open. `0` disables. Note this is a PER-IP bound: it throttles one abusive client, not the fleet-wide reconnect a rolling update causes (those arrive from thousands of distinct IPs) — see the two settings below. The edge now carries the same budget (`rateLimitAppWsUpgrade` in `deploy/pulumi`); this one keeps working while that policy is in shadow mode. |
| `WS_MESSAGE_LIMITS` | No | `1` (on) | Frontend gateway only. Count and bound the frames a client sends on an ALREADY-OPEN WebSocket (ADR-0040 L2b) — the chat turns no edge policy can ever see, because to the gateway a whole session is the single upgrade request. Budgets come from the shared catalog (`src/lib/limits/rules.js`: `chat-turn`, `ws-control`); a socket past its budget is closed with WebSocket status 1008 and the client reconnects on its jittered backoff. Set to `0` for the pre-ADR-0040 behaviour. |
| `WS_UPGRADE_MAX_INFLIGHT` | No | `32` | Frontend gateway only. Ceiling on concurrent `/api/auth/websocket-scope` resolutions per pod. Every WebSocket upgrade resolves the session, runs FGA checks and reads budgets (ADR-0020), so a reconnect herd amplifies straight into WorkOS and Postgres. Past the ceiling upgrades are shed with `503` + `Retry-After` instead of queueing, and the client retries on its jittered backoff. `0` disables the ceiling. |
| `WS_SCOPE_CACHE_TTL_MS` | No | `10000` | Frontend gateway only. How long a resolved WebSocket scope is memoised per (session, project, conversation), plus single-flight coalescing of concurrent upgrades for the same key. Deliberately PER-POD and in-memory: the payload carries an access token, which must not land in the shared cache. Keep it short — it bounds how long a revoked session can still ride a cached scope. `0` disables the memo (every upgrade re-resolves). |
| `SHUTDOWN_DRAIN_MS` | No | `2000` | Frontend gateway only. How long `server.js` keeps serving after SIGTERM before forcing exit: it starts failing `/api/healthz`, refuses new WebSocket upgrades, and lets in-flight requests and streaming answers finish. The 2s default is for local runs; the Kubernetes deployment sets 30s and sizes the pod's `terminationGracePeriodSeconds` above it, so a rolling update no longer drops live chat sessions (`deploy/pulumi/src/platform/rollout.ts`). |
| `CITATION_EVENTS_ENABLED` | No | `true` | Emit citation-health events (`packages/agent/src/agent/common/citation_events.py`) to `POST /api/internal/citation-events`, feeding the platform dashboard's citation-quality surface. `false`/`0`/`no`/`off` disables emission entirely; the answer path is unaffected either way. Backend (aiq-agent) service. |
| `CITATION_REGISTRY_TTL_SECONDS` | No | `86400` | TTL of per-conversation citation-source snapshots in the shared cache (lets a conversation keep prior-turn sources across restarts/replicas). |
| `LISTEN_DB_URL` | Yes, on Postgres | — | Direct (non-pooled) Postgres URL for the job SSE streams' LISTEN/NOTIFY (ADR-0083). Postgres sits behind a transaction pooler (PgBouncer) in Compose and Kubernetes, and a pooled LISTEN receives nothing. There is no default to the job-store URL: the `api` role on Postgres refuses to start without it (`require_direct_dsns`, called once at boot). The `chat` role and the workers do not LISTEN and do not need it. |
| `LOCK_DB_URL` | Yes, on Postgres | — | Direct (non-pooled) Postgres URL for every session advisory lock: `leader_lock` (collection TTL cleanup), `keyed_lock` (the re-ingest lock) and the ghost-job reaper (ADR-0083). A session lock taken through a transaction pooler is acquired on one server connection and "released" on another, so the lock leaks and the guarded work stops. Same database and role as `LISTEN_DB_URL` (`jobs`). A web, research-worker or ingest-worker process that has a Postgres `SUMMARY_DB` or `NAT_JOB_STORE_DB_URL` and no `LOCK_DB_URL` refuses to start (`require_direct_dsns`, called once at boot). Locks fail closed: if one cannot be taken, a leader election yields to nobody for that cycle and the next tick retries, and a re-ingest lock raises so the file fails and is rescanned. Unset on SQLite. |
| `QUERY_EMBED_CACHE_SIZE` | No | `512` | Max query embeddings kept in the retriever's LRU (one query is embedded once and reused across the per-collection fan-out). |
| `STATIC_RESULT_CACHE_COLLECTIONS` | No | `base_corpus` | Comma-separated collections whose retrieval results may be cached (static corpora only — never project/session collections). |
| `STATIC_RESULT_CACHE_TTL_SECONDS` | No | `3600` | TTL for cached static-collection retrieval results; in-process writes invalidate immediately via a collection version. |
| `EMBED_BASE_URL` | No | `https://openrouter.ai/api/v1` | Embedding model API base URL (an OpenAI-compatible embeddings endpoint). Drives provider inference for the embeddings key (see `EMBED_API_KEY`). |
| `RERANKER_PROVIDER` | No | `none` | Cross-encoder reranking for `knowledge_search`: `none` \| `openrouter` \| `jev` (the decision model, one noul per candidate — ADR-0064, an option to evaluate, not the default). The env value is only the default the config's `reranker_provider` field falls back to — **the shipped config hardcodes `openrouter`, so this env var does nothing in production** unless the YAML is changed to read it. YAML wins over env, and every value here is read once at import, so changing one requires a process **restart**. `none` hands reranking back to the judge. Removed names (`cohere`/`voyage`/`jina`/`nvidia`) log an error naming the migration, then fall back to the judge like any unknown name. |
| `RERANKER_MODEL` | No | `qwen/qwen3-reranker-8b` | Reranking model id on OpenRouter. The corpus is German, so a multilingual reranker is not optional, and every rerank is pinned to zero-data-retention endpoints, so the model must have one (`GET /api/v1/endpoints/zdr`). Read at import — restart required. |
| `RERANKER_BASE_URL` | No | `https://openrouter.ai/api/v1` | Override the host (a gateway, a self-hosted reranker speaking the same request and response shape, a test double). A trailing `/rerank` segment is stripped (the request path is appended by the caller). Read at import — restart required. |
| `RERANKER_API_KEY` | No | `OPENROUTER_API_KEY`, then provider inference from the base URL | Explicit reranker key override. Resolved through the shared resolver like the embeddings key; when nothing resolves at startup the cross-encoder is not built and the judge reranks. This is the PLATFORM key: since 2026-09-10 each search re-resolves the credential from the turn's organization, so an org with its own key (BYOK) reranks on it and this value is the fallback for turns that have no organization in scope. A BYOK hit replaces the key and the base URL, never the model. |
| `RERANKER_TIMEOUT_SECONDS` | No | `3` | Per-request bound on the cross-encoder call. A cross-encoder answers in ~100ms; 3s bounds a hung provider before the judge fallback, so worst case a turn pays 3s + the judge's own 30s bound. Five consecutive failures disable the cross-encoder for 5 min (breaker); per-search failure warnings are throttled to one per 5 min. Each successful rerank now leaves a usage event on the turn's ledger with the reranker model and its token count; the endpoint prices in search units and reports no cost, so the row's `cost_source` is `estimate` and its USD stays 0 rather than being invented. |
| `RERANKER_MAX_DOC_CHARS` | No | `4000` | Per-passage character budget sent to the reranker. Bounds a pathological chunk; a normal 1024-token chunk fits whole. |
| `CONSISTENCY_LLM_MODEL` | No | `LLM_MODEL`, then `openai/gpt-6-luna` (if `OPENROUTER_API_KEY` set) / `gpt-4o-mini` | Model for the end-of-wizard free-text intake consistency-check endpoint (`POST /v1/consistency-check`). Falls back to the generic `LLM_MODEL`, then the OpenRouter/OpenAI default. |
| `CONSISTENCY_LLM_API_KEY` | No | org BYOK, then `LLM_API_KEY`, then `OPENROUTER_API_KEY`, then provider inference | API key for the consistency-check LLM. Resolved through the shared resolver: an org BYOK credential (forwarded `x-grid-organization-id`) wins, then `CONSISTENCY_LLM_API_KEY` → `LLM_API_KEY` → `OPENROUTER_API_KEY` → the provider key inferred from the resolved base URL. If none resolves, the endpoint returns `error=llm_not_configured` (HTTP 200) so the wizard can still save. |
| `CONSISTENCY_LLM_BASE_URL` | No | `LLM_BASE_URL`, then `https://openrouter.ai/api/v1` (if `OPENROUTER_API_KEY` set) / `https://api.openai.com/v1` | Base URL for the consistency-check LLM (OpenAI-compatible `/chat/completions`). Falls back to `LLM_BASE_URL`, then the OpenRouter/OpenAI default. An org BYOK credential overrides this base URL (and the key) at request time. |
| `SUMMARY_LLM_MODEL` | No | `LLM_MODEL`, then `openai/gpt-6-luna` (if `OPENROUTER_API_KEY` set) / `gpt-4o-mini` | Model for the AI project-summary endpoint (`POST /v1/generate-summary`). Falls back to the generic `LLM_MODEL`, then the OpenRouter/OpenAI default. BYOK never changes the model. |
| `SUMMARY_LLM_API_KEY` | No | org BYOK, then `LLM_API_KEY`, then `OPENROUTER_API_KEY`, then provider inference | API key for the summary LLM, resolved through the shared resolver exactly like `CONSISTENCY_LLM_API_KEY` (org BYOK via forwarded `x-grid-organization-id` first, then `SUMMARY_LLM_API_KEY` → `LLM_API_KEY` → `OPENROUTER_API_KEY` → provider inference). If none resolves the endpoint returns `error=llm_not_configured` (HTTP 200). |
| `SUMMARY_LLM_BASE_URL` | No | `LLM_BASE_URL`, then `https://openrouter.ai/api/v1` (if `OPENROUTER_API_KEY` set) / `https://api.openai.com/v1` | Base URL for the summary LLM (OpenAI-compatible `/chat/completions`). Falls back to `LLM_BASE_URL`, then the OpenRouter/OpenAI default. An org BYOK credential overrides this base URL (and the key) at request time. |

---

## OIB Base Corpus Sync

The platform-owner base corpus (`base_corpus`, a name set in code, not configurable) is the PDFs admins upload. They live in SeaweedFS and are listed in one table; `packages/agent/src/agent/oib_sync.py` ingests what is not indexed yet, one sync cycle every ten minutes (the `base-corpus` housekeeping route). See [`docs/technical-reference/oib-sync.md`](../technical-reference/oib-sync.md). aiq-agent service.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `BASE_CORPUS_CACHE_DIR` | No | `/tmp/base-corpus` | This process's cache of base-corpus PDFs (ADR-0082 step A2). The corpus itself is the object `base-corpus/<file name>` in `SEAWEED_BUCKET` plus the `oib_corpus_files` table in `SUMMARY_DB`; a cached file is downloaded on demand, checked against the table's sha256, and may be lost at any restart. Nothing needs to persist here, and the backend needs no volume for it. |

---

## Permit-fixture renderer (`scripts/turn_census/render_fixture_permits.py`, development only)

The renderer runs the production permit pen over the precedent fixture office, **outside** the agent runtime, so it builds an OpenAI-compatible client directly from these env vars, which must match the `summary_llm` block in `configs/config_oib_openrouter.yml`.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `BACKFILL_SUMMARY_API_KEY` | Yes* | provider inference (`OPENROUTER_API_KEY` for the default base URL) | API key for the extraction LLM, resolved through the shared resolver: `BACKFILL_SUMMARY_API_KEY` → the provider key inferred from `BACKFILL_SUMMARY_BASE_URL`. The script runs outside the runtime, so BYOK does not apply. |
| `BACKFILL_SUMMARY_BASE_URL` | No | `https://openrouter.ai/api/v1` | Base URL for the extraction LLM. Drives provider inference for its key. |
| `BACKFILL_SUMMARY_MODEL` | No | `DEFAULT_MODEL`, then `openai/gpt-6-luna` | Extraction model id. Match the config's `summary_llm` model. |

*Required only when rendering the fixture; not needed by the running services.

---

## Local stack (`scripts/local-stack/`, development only)

Read by `scripts/local-stack/local-stack.sh` and the files beside it, never by the product. Set them in the shell before `task local:up` (and the same values for every later `task local:*`). [`local-stack.md`](../contributing/local-stack.md).

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `LOCAL_STACK_DIR` | No | `/var/tmp/local-stack` as root, else `$XDG_STATE_HOME/local-stack` (`~/.local/state/local-stack`) | Where the stack writes everything: the Postgres cluster, Redis, the backend's SQLite stores, logs, pid files, the test double's signing key. Outside the repository, and reachable by the `postgres` user when run as root |
| `LOCAL_STACK_PG_PORT`, `LOCAL_STACK_REDIS_PORT`, `LOCAL_STACK_WORKOS_PORT` | No | `55432`, `56379`, `4010` | Ports of Postgres, Redis and the WorkOS test double, on 127.0.0.1 |
| `LOCAL_STACK_UI_PORT`, `LOCAL_STACK_NEXT_PORT` | No | `3000`, `3001` | The gateway (`server.js`, what the browser opens) and `next dev` behind it |
| `LOCAL_STACK_API_PORT`, `LOCAL_STACK_CHAT_PORT` | No | `8000`, `8001` | The backend's `api` and `chat` roles |
| `LOCAL_STACK_UI_DIR` | No | `apps/workspace` | The UI directory `next dev` and the migrations run in. Next allows one `next dev` per directory, so a second stack runs from a copy (`local-stack.sh copy-ui <dir>`) |
| `LOCAL_STACK_BACKEND_CONFIG` | No | `configs/config_oib_openrouter.yml` | The backend's config file |
| `LOCAL_STACK_FLAGS` | No | _(none)_ | Comma-separated feature flags the local office has on top of every `rollout` flag and `runtime-model-config` |
| `LOCAL_STACK_UI_MODE` | No | `dev` | `dev` runs `next dev` behind the gateway; `production` builds the UI at `up` and the gateway serves the build. `explore` needs `production`, and `workos-redirect.cjs` loads under `NODE_ENV=production` only with it |
| `LOCAL_STACK_WORKOS_ORIGIN` | Set by the stack | — | The test double's URL, read by `workos-redirect.cjs` in the UI's processes |
| `LOCAL_STACK_COOKIE`, `LOCAL_STACK_EXPLORE_DIR` | Set by the stack | — | The session and the trace directory `explore.sh` runs Bombadil with |
| `EXPLORE_MINUTES`, `EXPLORE_USER` | No | `5`, `anna` | How long `task local:explore` runs, and as whom |
| `BOMBADIL_BIN` | No | `~/.cache/bombadil/<version>/bombadil`, downloaded and checked against its pinned sha256 | The Bombadil binary `explore.sh` runs |
| `CHROME` | No | Playwright's Chromium under `/opt/pw-browsers` or `~/.cache/ms-playwright`, else what Bombadil finds | The browser Bombadil drives |
| `LOCAL_STACK_UI_ORIGIN`, `LOCAL_STACK_COOKIE_ANNA`, `LOCAL_STACK_COOKIE_BERT` | Set by the stack | — | What `smoke-memory.cjs` opens and as whom |
| `PLAYWRIGHT_MODULE` | No | `playwright`, then `/opt/node-tools/node_modules/playwright`, then the UI's `playwright-core` | The Playwright package `smoke-memory.cjs` loads |
| `PGBIN` | No | the newest `/usr/lib/postgresql/*/bin` | PostgreSQL server binaries, as for `scripts/rls-test-db.sh` |

---

## Turn Census (`scripts/turn_census/`, development only)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `REC_OUT` | Set by the census | — | Path of the JSON-lines file `scripts/turn_census/sitecustomize.py` appends one record per model call to. `census.py` sets it for the agent process it starts; do not set it by hand. Empty or unset, nothing is recorded. The application never reads it. |
| `STARTUP_PROBE_IN_TREE` | Set by the startup probe | — | Marks the process `scripts/turn_census/startup_probe.py` re-executed with this checkout first on `PYTHONPATH`, so it does not re-execute again. Do not set it by hand. |
| `EVAL_ENVELOPE` | Set by the suite | — | The signed `X-Grid-Request-Context` envelope `scripts/turn_census/suite_fixtures.py` mints for each run of the precedent eval (`--set precedent`). `scripts/turn_census/sitecustomize.py` hands it to the agent's `project_context` as the header a chat turn carries, so the turn reads the fixture office as the BFF would send it. Never set in a deployment; the agent reads the real header from the request. |
| `EVAL_ENVELOPE_SIG` | Set by the suite | — | The signature over `EVAL_ENVELOPE`, made with the run's `INTERNAL_API_TOKEN`, read by the same `sitecustomize.py` patch as the signature header. Set together with `EVAL_ENVELOPE`; the agent verifies it as it would a real one. Never set in a deployment. |
| `SUITE_JUDGE_MODEL` | No | `openai/gpt-6-luna` | The OpenRouter model `scripts/turn_census/judge.py` asks for the precedent eval's meaning checks (`says_none`, `caveat`): one yes/no question per check about what the answer means. Read once at import. Changing it changes the judge, so re-validate the rubric on captured answers before trusting a new score. Development and eval runs only. |

---

## File Upload

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `FILE_UPLOAD_ACCEPTED_TYPES` | No | `.pdf,.docx,.txt,.md,.csv,.xlsx,.pptx,.dxf` | Comma-separated list of accepted file extensions (include leading dots). A `.dxf` is shown, indexed and downloadable as a PDF the backend draws from it (ADR-0152); it needs nothing else configured. Governs **non-image** types only. Building models and BCF files (`.ifc`, `.ifczip`, `.bcfzip`, `.bcf`) follow the `ifc-models` flag and are stripped from this list; a BCF file is stored, never indexed. **Image types (`.png,.jpg,.jpeg,.webp`) are derived, not env-listed**: they are offered automatically when the `image-upload` WorkOS flag allows AND the backend reports a configured VLM (`vlm_available`, derived from `VLM_*`). Listing images here has no effect without a VLM — they are stripped from the client accept-list and rejected server-side (400) whenever the flag is off OR the VLM capability is absent (fail-closed), closing the old silent-failure hole where env-listed images without a VLM were accepted then failed ingestion. |
| `FILE_UPLOAD_MAX_SIZE_MB` | No | `100` | Default maximum size of **one** uploaded file, in decimal MB (1 MB = 1,000,000 bytes), on every shelf: project Dateiablage, Büroarchiv and chat attachments. Not a batch or total limit (the storage quota bounds totals). **Per-organization override:** platform staff set an organization's own value in Platform → Storage (`maxUploadFileBytes` in `organizations.settings`, `PUT /api/platform/organizations/{id}/upload-limit`), from 1 MB up to the transport ceiling, max(this value, `BIM_MAX_IFC_BYTES`), fixed at boot in `next.config.ts`, because bytes beyond it never reach the app. The server (`assertFileSizeAllowed`, 413 naming the limit) and the browser's label and check use the organization's value; this variable is the value for organizations without one and for public pages. A `.ifc`/`.ifczip` is measured against `BIM_MAX_IFC_BYTES` instead, which no organization value overrides. The chat session's attachment total follows this value too, raised to the organization's per-file limit when that is higher. |
| `DEFAULT_STORAGE_QUOTA_BYTES` | No | _(unset)_ | Fleet-wide default per-organization storage quota, in bytes (ADR-0042). Unset means unlimited, which is the pre-existing behaviour. An org-level value set in Organization → Storage always wins, and an explicit org-level "unlimited" beats this default. |
| `STORAGE_ALERT_THRESHOLD_PERCENT` | No | `80` | Share of its storage quota at which an organization is warned that it is running out of space (ADR-0042), as a percentage. An hourly sweep (`POST /api/internal/storage/alerts`, driven by the `storage-alerts` CronJob) raises an inbox item for every active member holding `org:settings:manage`; escalation at 90% and 100% is automatic and not configurable, so that "you have run out" stays a distinct message from "you are nearly out". The alert fires **once per crossing** rather than once per sweep — an already-live row suppresses re-emission, so a dismissed warning is not resurfaced every hour — and outstanding rows are retired when usage falls back below the threshold, which is what lets a later re-crossing alert again. Organizations with no quota are skipped entirely. A value outside `(0, 100]` falls back to `80` rather than disabling the warning, because a typo must not silently switch off the notice that stops a tenant walking into a full disk. Frontend service. On Kubernetes it is set from the Pulumi stack key `grid-oib:storageAlertThresholdPercent`, which **rejects** an out-of-range value at deploy time (where an operator is present to read the error) instead of quietly clamping it; the schedule and on/off switch are `grid-oib:storageAlertSchedule` (default `0 * * * *`) and `grid-oib:storageAlertsEnabled` (default `true`). |
| `FILE_UPLOAD_MAX_FILE_COUNT` | No | `10` | Maximum number of files a **chat session** may hold. Does not apply to the project Dateiablage or the Bürobibliothek (those are bounded by storage quota). |
| `FILE_EXPIRATION_CHECK_INTERVAL_HOURS` | No | `0` | Hours after upload before files may expire (0 = no expiry shown). Should match backend TTL (e.g., 12 hours). |
| `MALWARE_SCAN_URL` | No | _(unset)_ | The malware scanner (ADR-0157, `apps/workspace/bff/malware-scan`): `tcp://<host>:<port>` of a clamd. Each scan asks clamd's `VERSION`, refuses a signature database older than 48 hours, and streams the bytes with `INSTREAM`; only the exact reply `stream: OK` is clean, a `FOUND` is infected (a limit heuristic, `Heuristics.Limits.Exceeded.*`, is a failed scan), and everything else, no connection and a timeout included, fails. Unset, or any value the client does not accept, every scan fails `not-configured`, so nothing that waits on a clean scan is ever filed. `fake://` selects a development scanner that finds only the EICAR test string, and only where `APP_ENV` is development, dev or local; never by `NODE_ENV`. On Kubernetes the Pulumi program sets `tcp://clamav:3310` on the frontend and the `bff-jobs` pool exactly when the stack's `malwareScanEnabled` is true (off by default), and refuses a `malwareScanUrl`. Compose passes it through unset; start clamd with `--profile malware-scan` and set it to `tcp://clamav:3310`. Read per scan. Frontend and `bff-jobs`. |

---

## Frontend

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `BACKEND_URL` | Yes | `http://api:8000` (Docker), `http://localhost:8000` (local) | The backend's **`api` role** (ADR-0082): every HTTP call of the BFF, the purger, the housekeeping clock and the workers goes here. It serves no chat socket. |
| `BACKEND_CHAT_URL` | Yes (the gateway, `server.js`) | `http://chat:8000` (Docker), `http://localhost:8001` (local) | The backend's **`chat` role**, dialled by the WebSocket proxy and by the wake job of the `bff-jobs` pod (`lib/turns/headless-turn.ts`, ADR-0106), and by nothing else. Required with no fallback to `BACKEND_URL`: the gateway refuses to start without it. |
| `BACKEND_REPLICAS` | No | `1` | Kubernetes only (Pulumi-injected). The modulus of the conversation-id hash while `CHAT_AFFINITY` is on, so it must equal the StatefulSet's replica count. With one replica, or with affinity off, every socket goes to `BACKEND_CHAT_URL`. |
| `BACKEND_POD_WS_TEMPLATE` | No | unset | Kubernetes only (Pulumi-injected). The per-pod WebSocket address with a literal `{i}`, e.g. `ws://aiq-agent-{i}.aiq-agent-headless:8000`. Unset means every socket goes to `BACKEND_CHAT_URL`. |
| `CHAT_AFFINITY` | No | `1` (on) | See [Backend Configuration](#backend-configuration). Read by the gateway at start-up: off sends every chat socket to `BACKEND_CHAT_URL`. |
| `FILES_URL` | Yes | `http://files:8700` (Docker), `http://localhost:8700` (local) | The file service (`apps/files`): every byte the web app stores or hands out, and every document it wants read, goes here (`bff/files/client.ts`), with the internal token and the organisation as headers. The purger reads it too (`purger/files.js`, default `http://files:8700`): erasing a project forgets its home and its chats' homes there, so the purger must be allowed to reach the service. |
| `NEXT_PUBLIC_BACKEND_URL` | No | `http://localhost:8000` | Public-facing backend URL. Fallback if `BACKEND_URL` is not set. Never a fallback for `BACKEND_CHAT_URL`. |
| `FRONTEND_INTERNAL_URL` | No | `http://frontend:3000` | In-cluster base URL of the BFF, for the services that call its token-guarded `/api/internal/*` routes: the aiq-agent tier and the **purger**, which retries a chat erasure its delete request could not finish through `POST /api/internal/conversations/[id]/erase` (`docs/architecture/deletion-pipeline.md`). Set in both compose files and by Pulumi; not read by the frontend itself. The agent tier reads it in one place, `packages/agent/src/agent/common/bff_http.py`, which falls back to `FRONTEND_URL` and then to the default; the corpus store and the permit-records client refuse to run without it instead. |
| `PORT` | No | `3000` | Node.js gateway listen port. |
| `FRONTEND_PORT` | No | `3000` | Docker host port mapping for the frontend container. |
| `NEXT_PUBLIC_POSTHOG_HOST` | No | _(unset)_ | Public PostHog host (e.g. `https://eu.i.posthog.com`). Read by the BFF per request into `AppConfig`, so no rebuild is needed to change it. Unset (or unset token) keeps the browser client disabled — no events leave the browser. Frontend service. On Kubernetes it is set from the Pulumi stack key `grid-oib:posthogHost`. |
| `NEXT_PUBLIC_POSTHOG_SESSION_REPLAY` | No | `true` | `false`/`0` stops the browser recording sessions. While on: all inputs and all text masked, images, video, canvases and embeds blocked, the PDF and IFC viewers excluded (`ph-no-capture`), anything carrying a signed URL (`sig=`) blocked, request headers recorded without credentials or `x-grid-*`, bodies only for failed requests outside the credentials, internal, auth and audit-portal endpoints, URL query strings stripped (`apps/workspace/bff/analytics/posthog.ts`). Named in the privacy notice. Read by the BFF per request. On Kubernetes, `grid-oib:posthogSessionReplay` (default true). Frontend service. |
| `NEXT_PUBLIC_POSTHOG_REPLAY_SAMPLE_RATE` | No | `1` | Share of sessions recorded while replay is on, 0..1; an invalid value falls back to 1. Lower it when PostHog's 5K recordings a month run out (the $0 billing limit drops the rest). On Kubernetes, `grid-oib:posthogReplaySampleRate`. Frontend service. |
| `NEXT_PUBLIC_POSTHOG_PROXY` | No | `true` | Browser events and the SDK's assets go through the app's own `/ingest` relay (`apps/workspace/app/ingest/[...path]/route.ts`), which forwards an allow-list of headers (never cookies) to `NEXT_PUBLIC_POSTHOG_HOST` read at runtime, so ad blockers do not drop them. `false`/`0` sends the browser straight to the PostHog host. Read by the BFF per request. Frontend service. |
| `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN` | No | _(unset)_ | Public PostHog project token (`phc_…`). Public by design (it ships in the client bundle), so it lives in plain config, not in secrets. Same runtime-plumbing and fail-open behaviour as `NEXT_PUBLIC_POSTHOG_HOST`. On Kubernetes it is set from the Pulumi stack key `grid-oib:posthogProjectToken`. |
| `POSTHOG_PERSONAL_API_KEY` | No | _(unset)_ | **Secret.** PostHog personal API key the BFF uses for PostHog Support: it opens a ticket for every product-feedback report and lists and updates those tickets on Platform → Feedback (`apps/workspace/bff/posthog-support/`). Server-side only, never sent to the browser. Needs the scopes `ticket:read` and `ticket:write`, plus `organization_member:read` for the Slack alert's „Übernehmen" (assigning a ticket to the signed-in platform owner by email); the conversations token comes from the project's public remote config, keyless. Opening a ticket sends this deployment's origin (from `WORKOS_REDIRECT_URI`), which must be in PostHog's Support → Allowed domains. Takes effect only together with `POSTHOG_PROJECT_ID`, `NEXT_PUBLIC_POSTHOG_HOST` and `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN`; with any of them unset, Platform → Feedback shows the local log only and no Support tickets are opened. On Kubernetes, the secret `grid-oib:posthogPersonalApiKey` in the stack's ESC environment (`esc env set matthiasbigl/grid-oib/<stack> pulumiConfig.grid-oib:posthogPersonalApiKey "phx_..." --secret`); unset there, the variable is not set at all. Frontend service (BFF) only, and the bff-jobs pool that inherits its environment. |
| `POSTHOG_PROJECT_ID` | No | _(unset)_ | Numeric PostHog project id for the Support API (`/api/projects/<id>/…`) and the ticket links on Platform → Feedback. Anything that is not digits counts as unset. Only meaningful with `POSTHOG_PERSONAL_API_KEY`. On Kubernetes, `grid-oib:posthogProjectId` (default `269895`, the platform's EU project), set on the pod only while the key is. Frontend service (BFF) only. |

---

## Admin

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `ADMIN_TOKEN` | No | `change-me-in-production` | Bearer token for admin-protected endpoints. Change in production. |
| `CORPUS_EXPORT_TOKEN` | No | (unset — export disabled) | Token for `GET /api/internal/oib-corpus`, which streams the OIB base corpus as one `.tar.gz` (the PDFs the sync ingests, flat under their basenames). Its only consumer was the answer-suite CI workflow, which has been removed; `task be:eval:answer-suite` ingests `data/oib` from disk instead, and the export stays until someone decides to delete it. Sent in the `x-internal-token` header, like the other internal routes, but checked against this secret only: it lived outside the cluster, in a repository secret, so a leak opens this one route and not the service token's memory writes. Fail-closed: unset or empty is 503. The backend export it proxies (`/v1/admin/oib/corpus.tar.gz`) also refuses without `ADMIN_TOKEN`, unlike the other admin routes. On Kubernetes set via `grid-oib:gridCorpusExportToken`. Frontend service only. |
| `INBOUND_MAIL_SIGNING_KEYS` | With inbound mail | (unset — signed route disabled) | The keys the inbound-mail Worker signs its requests to `POST /api/internal/signed/inbound-mail` with: RFC 9421 HTTP Message Signatures, `hmac-sha256`, over `@method`, `@target-uri`, `content-digest`, `content-length` and the envelope headers (`requireInternalSignature`, `apps/workspace/bff/internal-auth.ts`). A JSON object of keyid → base64 secret of at least 32 bytes, `{"mi-2026-10":"<openssl rand -base64 32>"}`, with **one or two** entries: rotate by adding the successor, moving the Worker to its keyid, then removing the old one. Fail-closed: unset, not JSON, empty, three or more keys, a keyid outside `[A-Za-z0-9._-]{1,64}`, a secret that is not base64 or is shorter than 32 bytes, or the well-known dev secret (`DEV_DEFAULT_SIGNING_SECRET`) outside a dev environment answers 503, and the Worker retries. The Worker must post to the origin of `WORKOS_REDIRECT_URI`, because `@target-uri` is checked against that pinned origin. Frontend service only; the same map goes to the Worker as a secret. |
| `INBOUND_MAIL_DOMAIN` | With project mail | (unset — the deployment receives no mail) | The receiving domain project addresses live in (`<local part>+<slug>.<token>@<domain>`, e.g. `inbox.example.org`, a subdomain so the apex's MX stay with the company's mail provider, ADR-0138), read by `inboundMailDomain()` (`apps/workspace/bff/inbound-mail/address.ts`), trimmed and ASCII-lowercased. A recipient on any other host, the parent domain included, is no project address. It is the deployment's half of the switch; the office's half is the `inbound-mail` WorkOS entitlement (ADR-0137). Also the authserv-id of the stored `Authentication-Results` line, the only domain a signed To or Cc may name the project in (a look-alike such as `example.org.evil.example` does not count), and the domain whose other project addresses are redacted from held mail. Unset: the address GET answers `unavailable` and the UI shows no address, the webhook answers 503 (`misconfigured`; the sender retries) and the receive and follow jobs refuse to run. Set by Pulumi from `inboundMailDomain` while `inboundMailEnabled` is true, absent otherwise. Frontend service and `bff-jobs`. |
| `INBOUND_MAIL_LOCAL_PART` | No | `project` | The local part of every project address, in front of the `+` (`project+<slug>.<token>@<INBOUND_MAIL_DOMAIN>`), read by `inboundMailLocalPart()` (`apps/workspace/bff/inbound-mail/address.ts`), trimmed and ASCII-lowercased; matched whole and case-insensitively. Cloudflare routes the one literal address `<local part>@<INBOUND_MAIL_DOMAIN>` to the Email Worker and, with the zone's subaddressing on, every `<local part>+<detail>@` with it (ADR-0138); the Worker gets the same value as its `ADDRESS_LOCAL_PART` binding. 1 to 32 of `[a-z0-9-]` without a hyphen at either end; anything else throws where an address is minted or parsed, so a misconfiguration fails loudly rather than minting addresses nothing routes. Changing it changes every project's address and stops the old ones. Set by Pulumi from `inboundMailLocalPart` while `inboundMailEnabled` is true. Frontend service and `bff-jobs`. |
| `INBOUND_MAIL_PAUSED` | No | `false` | The kill switch of the project-mail webhook (`inboundMailPaused()`, `apps/workspace/bff/inbound-mail/receive.ts`): the literal `true` (case-insensitive, trimmed) answers every delivery to `POST /api/internal/signed/inbound-mail` with 503 before reading it, and the sending servers retry for days; nothing bounces. Any other value is off. Set by Pulumi from `inboundMailPaused`, which also pauses the Email Worker itself (its `PAUSED` binding, effective without a frontend rollout); the first promote with a domain is paused (ADR-0138, [`kubernetes.md` §3c](kubernetes.md#3c-project-mail-cloudflare-email-routing-adr-0138)). Frontend service only (withheld from `bff-jobs`). |
| `INBOUND_MAIL_DIRECT_FILING` | No | `true` | The kill switch of direct filing alone (`directFilingEnabled()`, `apps/workspace/bff/inbound-mail/direct-filing.ts`; ADR-0137, amendment of 2026-11-03): the literal `false` (case-insensitive, trimmed) queues no sender job for a verified writer's mail (`queueSenderFiling`, `receive-sender.ts`): it keeps its class `verified_writer` and waits for any of the project's writers, as all mail did before direct filing (wait reason `paused`), and a sender job already queued files nothing (`direct_filing_off`). Never stricter than before: no mail becomes releasable by its member alone. Mail is still received; a mail held while it was off stays waiting for the writers when it is switched back on, unless sweep 7 or 15 (a re-scan, a re-read) queues its sender's filing again after that. Any other value is on. Set by Pulumi from `inboundMailDirectFiling` (default true) while `inboundMailEnabled` is true; the first lever for a sender-rule incident ([`kubernetes.md` §3c](kubernetes.md#3c-project-mail-cloudflare-email-routing-adr-0138)). Frontend service and `bff-jobs`. |
| `CLOUDFLARE_API_TOKEN` | Operator tool | — | Read-only access to the mail zone's Email Routing and DNS and the account's Workers scripts, for the project-mail launch-gate tool (`deploy/pulumi/scripts/inbound-mail-smoke.ts`, run from an operator's shell, [runbook](project-mail-runbook.md) §8), never a deployed service. |
| `INBOUND_MAIL_ZONE_ID` | Operator tool | — | The Cloudflare zone the receiving domain lives in, for the project-mail launch-gate tool (`deploy/pulumi/scripts/inbound-mail-smoke.ts`, run from an operator's shell, [runbook](project-mail-runbook.md) §8), never a deployed service. |
| `INBOUND_MAIL_ACCOUNT_ID` | Operator tool | — | The Cloudflare account that owns the Email Worker, for the project-mail launch-gate tool (`deploy/pulumi/scripts/inbound-mail-smoke.ts`, run from an operator's shell, [runbook](project-mail-runbook.md) §8), never a deployed service. |
| `INBOUND_MAIL_WORKER` | Operator tool | — | The Worker's script name, `inbound-mail-<stack>` (the stack output `inboundMailWorker` without " (paused)"), for the project-mail launch-gate tool (`deploy/pulumi/scripts/inbound-mail-smoke.ts`, run from an operator's shell, [runbook](project-mail-runbook.md) §8), never a deployed service. |
| `INBOUND_MAIL_APEX_MX` | Operator tool, `g0` only | (unset — no expectation) | The apex's MX hosts as they must stay, comma-separated, or `none` (`inbound-mail-g0.ts`): gate G0 fails if onboarding the subdomain moved them. For the project-mail launch-gate tool (`deploy/pulumi/scripts/inbound-mail-smoke.ts`, run from an operator's shell, [runbook](project-mail-runbook.md) §8), never a deployed service. |
| `INBOUND_MAIL_DMARC` | Operator tool, `g0` only | (unset — any one DMARC record passes) | The `_dmarc.<apex>` record the stack sets (`inboundMailDmarc`, or `dnsDmarc` on the app zone), compared whitespace-insensitively (`inbound-mail-g0.ts`): gate G0 fails on none, on two (receivers then apply neither, RFC 7489 §6.6.3), and on another value. For the project-mail launch-gate tool (`deploy/pulumi/scripts/inbound-mail-smoke.ts`, run from an operator's shell, [runbook](project-mail-runbook.md) §8), never a deployed service. |
| `INBOUND_MAIL_APP_ORIGIN` | Operator tool | — | The origin of `WORKOS_REDIRECT_URI` the signed probes post to, for the project-mail launch-gate tool (`deploy/pulumi/scripts/inbound-mail-smoke.ts`, run from an operator's shell, [runbook](project-mail-runbook.md) §8), never a deployed service. |
| `INBOUND_MAIL_TEST_ADDRESS` | Operator tool | — | A project address of the test office, never a customer's: where the probes are held. For the project-mail launch-gate tool (`deploy/pulumi/scripts/inbound-mail-smoke.ts`, run from an operator's shell, [runbook](project-mail-runbook.md) §8), never a deployed service. |
| `INBOUND_MAIL_KEY_ID` | Operator tool | — | The keyid the Worker signs with (`inboundMailSigningKeyId`), for the project-mail launch-gate tool (`deploy/pulumi/scripts/inbound-mail-smoke.ts`, run from an operator's shell, [runbook](project-mail-runbook.md) §8), never a deployed service. |
| `INBOUND_MAIL_SIGNING_KEY` | Operator tool | — | That key's base64 secret, from `pulumi config get inboundMailSigningKeys`; never stored. For the project-mail launch-gate tool (`deploy/pulumi/scripts/inbound-mail-smoke.ts`, run from an operator's shell, [runbook](project-mail-runbook.md) §8), never a deployed service. |
| `AUDIT_LOGS_ENABLED` | No | `false` | Gates WorkOS-native audit-trail emission (`recordAuditEvent` in `apps/workspace/bff/audit/service.ts`). Unset or anything but `true` suppresses every emit silently; `'true'` enables. Frontend service; on Kubernetes it is set from the Pulumi stack key `grid-oib:auditLogsEnabled` (see `deploy/pulumi/README.md`), not by hand. The audit viewer portal link is unaffected. |

---

## Project Memory

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `INTERNAL_API_TOKEN` | Yes (agent memory) | — | Shared service token authenticating the backend agent's memory writes to the internal BFF endpoint (`POST /api/internal/memory`). Must match between the `aiq-agent` and `frontend` services. Never ship the dev default outside dev. The frontend also derives from it (HMAC over a domain label) the key that signs the agent door's `requestState` when it asks the person to confirm an outside agent's destructive call (`lib/agent-api/confirmation.ts`); unset, or the dev default outside dev, the door asks nothing and runs the call as before. Every frontend pod must hold the same value, or a confirmation answered on another pod is refused. |
| `memory_reflection_llm` *(workflow config key, not env)* | No | unset | LLM ref in the chat-agent config that makes the async post-answer memory-reflection stage **available**. Unset = the stage is compiled out (no extra LLM call ever). Being available is necessary but not sufficient — each turn is still gated at runtime (next two rows). Set in `config_oib_openrouter.yml`. See `docs/architecture/project-memory-design.md` §3.5. |
| `STAGE_MAX_CONCURRENCY` | No | `4` | Maximum post-answer stage handlers running concurrently per backend process, **shared across all stages** (memory reflection and follow-up questions). Stages share the event loop with live chat turns; this bounds their background LLM traffic. Replaces `MEMORY_REFLECTION_MAX_CONCURRENCY`, which the stage primitive superseded — see `docs/architecture/post-answer-stages.md` §7.9. |
| `STAGE_MAX_PENDING` | No | `16` | Maximum post-answer stage handlers in flight per backend process, counted across all stages. Beyond the cap a stage is **dropped, not queued**, and records `outcome:"skipped", reason:"pending_cap"` so load-shedding is a number rather than a silent absence. Replaces `MEMORY_REFLECTION_MAX_PENDING`. |
| `ALLOW_AGENT_ORG_MEMORY` | No | `false` | When `true`, the internal memory endpoint accepts **agent-authored organization-scoped** writes. Default-deny: org-wide memory reaches every project in the tenant and the service-token endpoint cannot verify the human's org role, so an autonomous/prompt-injected write would poison the tenant (audit finding S1). Leave unset unless you accept that risk; org-wide findings are otherwise a human-only action via the org-memory panel. |

---

## Agent Skills (ADR-0046)

The org skill toolbox, and project-level **definitions** — a prompt on a timer that may attach a skill — fired manually or on a cron schedule by a Hatchet scheduled run of `fire-task-definition` in the `bff-jobs` worker (ADR-0150; the scheduler container and its `SKILL_SCHEDULER_*` variables are gone, as are the Workflows feature and its `GRID_WORKFLOW*` variables). These variables keep their skill-era names although the tables they govern are now `task_definitions`/`task_runs` (migration 0086). See `docs/architecture/agent-skills.md`.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `MAIL_IMPORT_MAX_BYTES` | No | `25000000000` | The largest Outlook archive an import accepts, in bytes (decimal, like every size the UI shows). Capped at 32 MiB × 10,000 parts, S3's multipart limit. The staged archive counts against nothing while it uploads; the storage quota is checked against its size when the import starts, and per file as it is filed. Frontend service. |
| `HITL_RESPONSE_TIMEOUT_SECONDS` | No | `1800` | How long a human-in-the-loop prompt stays open before the turn gives up and fails (ADR-0033 follow-up). Generous on purpose — a clarifying question can legitimately sit while somebody checks a drawing — but finite: an unanswered prompt used to pin the turn and its langgraph checkpoint indefinitely, released only when a *new* turn on the same conversation cancelled the stale task. A shared conversation makes that worse, since the asker can close the tab while colleagues keep reading. On expiry the prompt is abandoned rather than answered, so the client renders a failed turn instead of a response the user never gave. Agent service. |
| `CHAT_TURN_DEADLINE_SECONDS` | No | `2700` | The chat turn's deadline, on the turn's own clock: from `RUN_STARTED`, minus the time it waits on a person's answer to a HITL question (that wait has `HITL_RESPONSE_TIMEOUT_SECONDS`). A turn still running at the deadline is cancelled like a Stop and ends with `RUN_ERROR{code: workflow_error, details: "turn_deadline_exceeded: …"}`, so the reader gets an error card instead of „Denkt nach…" forever; before it, a model call, tool or graph that never returned held the turn indefinitely while its heartbeat kept the spinner alive. The default sits above the in-process deep-research fallback's own budget (`DEFAULT_MAX_RUN_SECONDS`, 2400 s), which ends with an answer; a test fails if it drops below it. `0` disables. Agent service (`agent_host.chat_turn`). |
| `SKILL_MIN_INTERVAL_MINUTES` | No | `15` | Minimum cadence a definition's cron expression may have; enforced at save time in the BFF. Frontend service. |
| `SKILL_RUNS_RETENTION_DAYS` | No | `90` | Run-history retention; the hourly `task-runs-prune` task deletes older `task_runs` rows. `bff-jobs` worker. |
| `RUN_RECONCILE_STALE_MINUTES` | No | `10` | The run reconciler (`lib/runs/reconcile.ts`, run every minute by the `runs-reconcile` task of the `bff-jobs` worker) asks the job store about a still-`queued`/`running` run once nothing has checked it for this many minutes, and closes it if the job has ended. Ten because the backend's ghost reaper fails a job whose worker went silent after 5 minutes and the worker's own delivery retry is done in 30 s. A run that is genuinely still working is asked again once per window. Frontend service. |
| `RUN_RECONCILE_UNKNOWN_GRACE_MINUTES` | No | `120` | A run the job store has no record of (404, e.g. expired after its 24 hours), or one that never got a backend job id, is closed as failed with a "could not be recovered" reason once it is this old. Never shorter than the stale window. 120 is three times the deep-research wall clock (2400 s), so a run that did start has ended by then. Frontend service. |
| `SKILLS_CACHE_TTL_SECONDS` | No | `60` | Seconds an organization's resolved skill set (builtin + org, shadowing applied) is cached in the shared Dragonfly/Redis cache (`agent.skills.resolver`, ADR-0020) before re-resolving via the BFF internal endpoint — cutting per-turn resolution across replicas and restarts. Cache-only/fail-open: a miss or fetch error falls back to the builtin set. `0`/invalid falls back to `60`. Backend (aiq-agent) service. See `docs/architecture/agent-skills.md`. |

The `bff-jobs` worker reuses `APP_DATABASE_URL` and the Hatchet connection (`HATCHET_CLIENT_*`). Scheduled runs go through the same submit as interactive research, as `bulk` priority. A full cluster makes a run wait on Hatchet (it is recorded `queued` until a worker starts it), so capacity never skips an occurrence; only an organization's waiting queue past `MAX_QUEUED_JOBS_PER_ORG` does, and that occurrence is recorded as `skipped` and not retried until its next slot.

---

## BFF Jobs Pool (ADR-0079, ADR-0150)

Read by `apps/workspace/workers/jobs/index.js`, the entry point of the `bff-jobs` pod (the frontend image, internal only), and by the bundled services it runs (`dist-jobs/slice.mjs`): the Hatchet worker of the `bff-job` task and the sweep that dispatches the `bff_job_queue` rows no run is coming for. The pod answers its probes' `/api/healthz` on `PORT` itself. It also needs the frontend's whole environment (the jobs call the same services the routes do), which Pulumi and Compose give it, and `APP_DATABASE_URL`. Every process that enqueues a job (the frontend and this pod) needs the `HATCHET_CLIENT_*` connection; without it a job is stored and its run starts only once a `bff-jobs` pod that has it sweeps. `BFF_JOBS_MODE`, `BFF_JOBS_URL` and `BFF_JOBS_POLL_MS` are no longer read.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `HATCHET_CLIENT_TOKEN` | **Yes** | — | The Hatchet SDK's API token (the SDK's own variable, read by `@hatchet-dev/typescript-sdk`). A secret. Also read by the frontend, which triggers a run for every enqueue. |
| `HATCHET_CLIENT_HOST_PORT` | **Yes** | — | The engine's gRPC address, `host:port` (the SDK's own variable). |
| `HATCHET_CLIENT_API_URL` | **Yes** | the token's `server_url` | The REST API's base URL (the SDK's own variable), which the scheduling tasks' crons and the cancels use. The token's default is the dashboard's localhost, so it is always set; "Hatchet client" below. |
| `HATCHET_CLIENT_TLS_STRATEGY` | No | `tls` | `none` inside the cluster (the SDK's own variable). |
| `HATCHET_CLIENT_NAMESPACE` | No | (none) | Prefix of the task and worker names, one per stack (`prod`), so stacks sharing an engine never take each other's runs (the SDK's own variable). |
| `BFF_JOBS_CONCURRENCY` | No | `2` | Runs one replica takes at once: the Hatchet worker's slots, and the per-organization cap when `BFF_JOBS_MAX_PER_ORG` is 0. Pulumi `bffJobsConcurrency`. |
| `BFF_JOBS_DRAIN_SECONDS` | No | `60` | After SIGTERM the worker takes no new run and lets the ones in hand finish for up to this long; the row of a run cut off is then given back at once (`releaseInFlightJobs`), and Hatchet retries the run on another pod, which takes it without waiting out `BFF_JOBS_STALE_SECONDS`, from the progress the row saved. If the give-back fails, the row goes stale as before. Pulumi `bffJobsDrainSeconds`; the pod's grace period is this plus 30 s. |
| `BFF_JOBS_STALE_SECONDS` | No | `180` | A row whose holder (one attempt of a run) has been silent this long, by the newer of its heartbeat (refreshed every 15 s while the slice runs) and its take, is taken over by the next run, or dispatched again by the sweep. Never below the slice timeout plus 60 s, so a slice still running past its timeout is not run a second time beside itself. |
| `BFF_JOBS_MAX_ATTEMPTS` | No | `3` | Attempts of one job (counted on its row) before it is marked `dead` (its reason kept in `last_error`, its payload reduced to ids; deleted after `BFF_JOBS_DEAD_RETENTION_DAYS`). A slice that makes progress gives the count back. The `bff-job` task's Hatchet retries are this number; a job going dead ends them with the SDK's non-retryable error. |
| `BFF_JOBS_RETRY_BACKOFF_SECONDS` | No | `30` | How long a failed job waits before its second attempt; each further attempt doubles it, to at most 15 minutes (Hatchet's retry-after, engine v0.111.0 or later). `0` retries at once. |
| `BFF_JOBS_DEAD_RETENTION_DAYS` | No | `14` | How long a `dead` job is kept as a trace before it is deleted (checked every minute by every `bff-jobs` replica's sweep). A project's purge deletes its jobs at once. |
| `BFF_JOBS_MAX_PER_ORG` | No | `0` | Most `bff-job` runs one organisation has at once **across the whole fleet**: the task's `GROUP_ROUND_ROBIN` concurrency on `input.organization_id`. 0 means `BFF_JOBS_CONCURRENCY`, because Hatchet needs a number. Pulumi `bffJobsMaxPerOrg`. |
| `BFF_JOBS_SLICE_TIMEOUT_MS` | No | `300000` | The `bff-job` task's execution timeout: a run that outlives it is a failed attempt. |

### Filing suggestions

Read by the BFF where an upload batch is sealed and settled (`apps/workspace/bff/filing/trigger.ts`).

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `FILING_SUGGESTIONS` | No | on | `off` stops the agent from judging where an upload belongs: no `filing_review` job is queued and no model call is made. Open suggestions stay until decided. |

### Notices of a new Fassung (ADR-0130)

When a document is linked as the newer Fassung of another, an organization with the WorkOS flag `piloti-notices` (off by default) has the agent compare the changed pages and propose marks where something moved, through the `revision_notice` job, as the person whose upload or link made the Fassung (`apps/workspace/bff/revision-notice/`). The delay is read by the BFF that announces the Fassung, the page cap by the `bff-jobs` BFF that runs the job.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `REVISION_NOTICE_DELAY_SECONDS` | No | `120` | How long a notice waits after the Fassung is announced before a worker may claim it, so re-reads and relinks have settled. `0` to `3600`. |
| `REVISION_NOTICE_MAX_PAGES` | No | `3` | Most pages one notice looks at: one vision call each on the office's vision credential, and none for a page the index shows unchanged. `1` to `10`. The job is one slice, so keep this many calls inside `BFF_JOBS_SLICE_TIMEOUT_MS`; a retry answers the pages already compared from the cache. |
| `DOCUMENT_CHECK_DAILY_LIMIT` | No | `25` | Most checks of a new document against the project's other documents (`document_check`, ADR-0130) one organization may start per day, each a full agent turn on the uploader's budget. `0` switches the checks off. A version over the cap is skipped for good, not queued later. Read by the BFF in `lib/document-check/check.ts` |
| `DOCUMENT_CHECK_MAX_BATCH` | No | `10` | A settle batch that announces more documents than this (a bulk folder upload or import) is not checked at all. Read by the BFF in `lib/document-check/check.ts` |

### Wakes of the agent (ADR-0106)

An event on an Anmerkung (a reply that addresses the agent, a reply on the agent's own open question, a delegation to the agent) wakes the agent through the `piloti_wake` job, which opens the chat socket as the person who acted. Only for an organization with the WorkOS flag `piloti-wakes` (off by default). The job dials the backend's chat role exactly as the gateway does, so the `bff-jobs` pod reads `BACKEND_CHAT_URL`, `BACKEND_REPLICAS`, `BACKEND_POD_WS_TEMPLATE` and `CHAT_AFFINITY` ([Frontend](#frontend)) and signs with `INTERNAL_API_TOKEN`. The caps are read by the BFF that takes the reply (at enqueue) and by the `bff-jobs` BFF (at claim), so set them on both.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `WAKE_MAX_PER_MARK_HOUR` | No | `6` | Most wakes of the agent one Anmerkung gets in a rolling hour. Counted over the `agent_wakes` rows that were let through, at enqueue and again when the job is claimed; a held wake is recorded as `suppressed` (`cap:mark-hour`) and audited as `piloti.wake.suppressed`. `0` lets none through. |
| `WAKE_MAX_PER_PERSON_DAY` | No | `50` | Most wakes one person's acts cause in a rolling day, across every document of the organization. Held the same way (`cap:person-day`). |

### Asks to the agent (ADR-0124)

An outside agent asks the agent through `POST /api/agent-asks` (the MCP operation `agent-ask-create`, the A2A door's `SendMessage`); the BFF that takes the ask opens the chat socket as `bff-jobs` does for a wake, so it reads the same `BACKEND_CHAT_URL` and signs with `INTERNAL_API_TOKEN`. Without either, an ask ends `failed` with the reason, never a 500.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `AGENT_ASK_MAX_SECONDS` | No | `2820` | How long an ask may stay `submitted` or `working` before it is ended `failed`, by the `agent-ask-expiry` sweep (every five minutes) or by the next read of it (`agent-ask-get`, a cancel), whichever comes first: its turn's outcome notice never arrived, as when a replica died mid-turn. The web tier reads it for a read and the `bff-jobs` worker for the sweep, so an override goes on both (in Pulumi the worker inherits the frontend's environment, `bff-jobs-env.ts`); set on one only, the read and the sweep end asks at different ages. The chat turn's own deadline (`CHAT_TURN_DEADLINE_SECONDS`, 2700) plus two minutes for the notice, so an ask is never ended while its turn may still answer; `ask-wire.spec.ts` holds the default to that deadline. |

---

## Decision model (ADR-0064)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `DECISIONS_ENABLED` | No | `true` | Whether the decision model (TypeSafe Jev via OpenRouter's alpha Decisions endpoint) is consulted at all: the turn-start decision, the retrieval judge's yes/no, the `jev` reranker. `false` runs every turn exactly as before the decisions existed. Every use is fail-open; this is the one switch that turns them all off. |
| `DECISIONS_MODEL` | No | `typesafe/jev-1.13` | The decision model id on the Decisions endpoint. |
| `DECISIONS_IMAGE_MODEL` | No | `liquid/d1.3-ultra` | The decision model id for a decision whose state shows images (the revision compare's triage, the sheet reading, the count, the photo check); sent with TypeSafe's experimental image header, which other vendors ignore. |
| `DECISIONS_URL` | No | derived | The Decisions endpoint (`<openrouter origin>/api/alpha/decisions`). Only for a mock or a proxy. |
| `DECISIONS_API_KEY` | No | — | A dedicated key for the endpoint; falls back to `OPENROUTER_API_KEY` through the shared credential resolver, BYOK first. A BYOK org whose key points anywhere but `openrouter.ai` skips every decision. A ZDR-only org is decided for: every call is pinned to zero-data-retention endpoints (ADR-0074). |

## Application

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `APP_ENV` | No | `development` | Application environment. Set to `production` in release Docker build. |
| `GIT_SHA` | No | — (`unknown`) | The commit the running image was built from. **Not set by hand:** CI's image build (`.github/actions/build-image`) passes `--build-arg GIT_SHA=${{ github.sha }}` and both Dockerfiles re-export it as an env var, so every published image carries the commit that built it. An image whose inputs did not change is re-tagged rather than rebuilt, so this is the commit its code came from, which can be older than the deployed tag. Nothing inside a container can read its own image tag, which is why a pilot report could not name a build. It appears in the `[boot]` startup line on **both** services and as `sha` on `/api/healthz` (BFF) and `/health` (aiq-agent) — so a deployment can be asked what it is running, over HTTP, days later. Unset (a locally built or hand-tagged image) reads back as `unknown` rather than a guess. Both services. |
| `LOG_LEVEL` | No | `INFO` | Logging level: DEBUG, INFO, WARNING, ERROR. |
| `PYTHONWARNINGS` | No | `ignore` | Python warnings filter. |
| `TIKTOKEN_CACHE_DIR` | No | `/app/tiktoken-cache` in the backend image; tiktoken's own temp-dir default elsewhere | Where tiktoken reads its BPE tables. The backend image downloads `cl100k_base` there at build (`apps/agent-host/Dockerfile`), and the chat workflow loads it at boot (`core/history.warm_token_encoder`), so no turn downloads it. Unset outside the image: the first process on a machine downloads it once into the temp dir. Backend image. |
| `UV_COMPILE_BYTECODE` | No | `1` in the backend image's build stage | Build-time only: `uv sync` writes `.pyc` for every installed package. The runtime stages set `PYTHONDONTWRITEBYTECODE=1`, so without it every process compiled every module from source on every start. Not read at runtime. |
| `PROJECT_PURGE_GRACE_DAYS` | No | see `docs/architecture/deletion-pipeline.md` | Grace period before soft-deleted projects are hard-purged (ADR-0011). |
| `PURGER_POLL_INTERVAL_MS` | No | `60000` | How often the purger (`purger/index.js`) polls the deletion queue for its next claim, in milliseconds. Purger service. |
| `FOLDER_PURGE_GRACE_DAYS` | No | `14` | Days a deleted folder stays in the project's Papierkorb, restorable, before the purger erases its documents and keeps it as a tombstone (ADR-0088). Capped at 23, like every grace period, so an erasure still finishes inside the GDPR's one month; empty or invalid means 14. Read by the BFF when a folder is deleted. |

---

## Research Workers (ADR-0021, ADR-0150, on Hatchet)

The submit path persists a deep-research job (`job_info`, `job_access`, the event store) and starts it as a `research-run` on Hatchet, whose input carries the job id, the organization, the priority and the encrypted payload only. Dedicated worker containers (`python -m agent_host.jobs.worker`, the `agent-worker` tier) run a Hatchet worker that registers the task; Hatchet holds fairness, priority, retries and the drain. The cancel route flips `job_info` to INTERRUPTED and cancels the run by its id (`research_orchestrator_runs`). The connection is the SDK's own `HATCHET_CLIENT_*` variables. See `docs/adr/0021-db-claimed-research-workers.md`.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `WEB_PUSH_VAPID_PUBLIC_KEY` | No | _(unset)_ | The public half of the VAPID key pair Web Push for the inbox signs with (ADR-0112): URL-safe base64, 65 bytes. Public by design; the BFF hands it to the browser as `applicationServerKey`. Set all three `WEB_PUSH_*` or none: with none the feature is off (the settings section is not drawn, inbox writes queue nothing); a partial or malformed set is off too and logs why once. Generate the pair with `npx web-push generate-vapid-keys --json` in `apps/workspace`, once per environment: changing it later invalidates every device's subscription. On Kubernetes, `grid-oib:webPushVapidPublicKey`. Frontend service, and the `bff-jobs` pool (it inherits the frontend's environment and is the one that sends). |
| `WEB_PUSH_VAPID_PRIVATE_KEY` | No | _(unset)_ | The private half, URL-safe base64, 32 bytes. A secret. Required with the public key. On Kubernetes, `pulumi config set --secret grid-oib:webPushVapidPrivateKey`, in `grid-secrets`. |
| `WEB_PUSH_SUBJECT` | No | _(unset)_ | The operator contact the push services may reach (VAPID `sub`): `mailto:you@example.org` or an `https://` URL. Required with the keys. On Kubernetes, `grid-oib:webPushSubject`. |
| `JOB_PAYLOAD_KEK` | **Yes** for research | — | 32-byte base64 key (`openssl rand -base64 32`) that AES-256-GCM encrypts a research job's `run_agent_job` payload, which carries **the user's auth token** plus identity/budget context. The payload travels in the `research-run` task input and so lands in Hatchet's database: without a key a research submit is refused (`PayloadKeyError`) rather than sent in the clear. Set it on the `chat` role (submit) and the `agent-worker` role (decrypt). Invalid base64, or a key that does not decode to exactly 32 bytes, raises `PayloadKeyError` rather than silently falling back. |
| `RESEARCH_RUN_TIMEOUT_SECONDS` | No | `7200` | How long one attempt of a research run may execute before Hatchet cancels it; the job then ends as FAILURE with the time-limit message, never as a cancel. A backstop well past the deep researcher's own 40-minute wall clock; the run stops itself first. Floor 60. |
| `RESEARCH_WORKERS` | No | `1` | The research worker's Hatchet slots: concurrent research runs per worker process. |
| `RESEARCH_WORKER_MAX_ATTEMPTS` | No | `3` | Attempts of a research run (`research-run` retries = this less one). Only a lost worker or the execution timeout spends one: a run that fails on its own, or whose payload cannot be read, is not retried. After the last, the on-failure task marks the job FAILURE. |
| `WORKER_LIVENESS_FILE` | No | `/tmp/research-worker.alive` | Marker file the Kubernetes liveness probe checks — the backend image ships no `pgrep`/procps. The research worker touches it every 15 s from its Hatchet worker's event loop, so a stale mtime means the loop hung. |

---

## Optional Integrations

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `LANGCHAIN_API_KEY` | No | — | LangSmith tracing API key. Latent in the data-flow register: a deployment with `REQUIRE_AUTH=true` refuses to start while it is set (`docs/compliance/data-flow-register.md`). |
| `LANGCHAIN_PROJECT` | No | — | LangSmith project name, read by LangChain itself when LangSmith tracing is on; nothing in this repo sets it. |
| `LANGCHAIN_TRACING_V2` | No | — | Set to `true` to enable LangSmith tracing. Latent in the data-flow register: a deployment with `REQUIRE_AUTH=true` refuses to start while it is set (`docs/compliance/data-flow-register.md`). |
| `WANDB_API_KEY` | No | — | Weights & Biases API key for experiment tracking. Latent in the data-flow register: a deployment with `REQUIRE_AUTH=true` refuses to start while it is set (`docs/compliance/data-flow-register.md`). |
| `LANGSMITH_TRACING` | No | — | LangSmith's newer name for `LANGCHAIN_TRACING_V2`, read by the LangChain library. Nothing in this repo sets it. Latent in the data-flow register: a deployment with `REQUIRE_AUTH=true` refuses to start while it is set (`docs/compliance/data-flow-register.md`). |
| `LANGSMITH_API_KEY` | No | — | LangSmith's newer name for `LANGCHAIN_API_KEY`. Latent in the data-flow register: a deployment with `REQUIRE_AUTH=true` refuses to start while it is set (`docs/compliance/data-flow-register.md`). |
| `ANTHROPIC_API_KEY` | No | — | The key an `llms:` entry of `_type: anthropic` would need (`agent.common.config_validation`); the shipped config routes every model through OpenRouter. Latent in the data-flow register: a deployment with `REQUIRE_AUTH=true` refuses to start while it is set (`docs/compliance/data-flow-register.md`). |
| `GOOGLE_API_KEY` | No | — | The key an `llms:` entry of `_type: google` or `gemini` would need; unused, as above. Latent in the data-flow register: a deployment with `REQUIRE_AUTH=true` refuses to start while it is set (`docs/compliance/data-flow-register.md`). |
| `GEOCODER_URL` | No | _(unset)_ | Base URL of a [Photon](https://github.com/komoot/photon) (OSM) geocoder (`apps/workspace/bff/geocoding`). Behind `GET /api/geocode`, the address search of the project creation dialog: Austrian addresses and places in (the adapter asks for the Austrian bounding box and drops every hit whose `countrycode` is not `AT`), coordinates, Bundesland (the intake `A2_land` token) and Gemeinde out. Unset (or not an http(s) URL), the route answers `{ enabled: false, results: [] }` and the dialog's address stays a plain text field: the typed line is kept as the project's address, and the Bundesland is found in the documents or asked in the setup review. Every keystroke-driven search is sent to this host. Off by default (ADR-0159): komoot's public instance, `https://photon.komoot.io`, needs no account and has no SLA (ADR-0151), but receives every keystroke, so a deployment opts in (its row in the data-flow register says so): on Kubernetes through `grid-oib:geocoderUrl` (empty by default; `deploy/pulumi/README.md`, "Geocoder"), in Compose as `${GEOCODER_URL-}`. The `bff-jobs` pool does not get it. Only same-origin redirects are followed; a search that fails, is throttled or takes over 4 s answers no results. Read per request. Frontend service. |

## Observability (OTel collector, Kubernetes/Pulumi-injected)

These are set by the Pulumi stack on the respective Deployments — not part of
`deploy/.env`. In Compose they are unset and export no-ops. Pulumi injects them
only when the collector is deployed: `observabilityEnabled` and at least one
consumer (Langfuse, `posthogLogsEnabled`, `posthogMetricsEnabled` or `posthogTracesEnabled`) —
`docs/deployment/kubernetes.md` §9; otherwise they stay unset and no producer
exports.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `OTEL_EXPORTER_OTLP_ENDPOINT` | No | unset | OTLP/HTTP collector endpoint. Python tiers get the FULL path (`http://otel-collector:4318/v1/traces` — the runtime's exporter posts as-is); the frontend gets the BASE URL (the BFF exports no traces). Every exporter derives its own signal path from either (`/v1/logs`, `/v1/metrics`): `otlp_resource.py`, `observability/otlp.js`. Unset → no log or metric export, and no meter provider. |
| `OTEL_SERVICE_NAME` | No | per-tier | `service.name` resource: `grid-ui` / `backend-chat` / `grid-agent-worker`. Every signal also carries `service.instance.id` from `HOSTNAME` (the pod name Kubernetes sets) and `process.pid`. |
| `TRACE_IDENTITY_ATTRIBUTES` | No | unset (off) | When `true`, keeps the `user.id` that `nvidia-nat` 1.9 sets from the verified subject and stamps `langfuse.session.id` and the organization onto every span; when off, the app strips the runtime's `user.id` and `<prefix>.user.id` before export (`UserIdentityStripProcessor`) (`packages/agent/src/agent/observability/langfuse_trace_attributes.py`), which is what turns anonymous spans into traces attributable to a user and a tenant. Keyed off the Langfuse tier (ADR-0044) rather than observability generally, and Kubernetes-only. Off by default because it is a privacy posture rather than a performance knob: ADR-0029 accepted that traces carry user content on the grounds that access is gated to platform operators, and making every span attributable to a named individual is a further step that should arrive with the product decision needing it. The processor runs ahead of the runtime's redaction processor, so these attributes stay redactable. Session grouping and input/output need no flag: the runtime already emits `session.id` and OpenInference `input.value`/`output.value`. Backend (aiq-agent) and agent-worker services. |

## PostHog (ADR-0100)

The browser and BFF read `NEXT_PUBLIC_POSTHOG_HOST` / `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN` ([Frontend](#frontend)). The Python tiers read their own pair, below. With either value of a pair unset, that runtime sends nothing to PostHog. LLM traces and scores never go from here to PostHog directly. They reach it through Langfuse's PostHog integration ([`observability/posthog-migration.md`](../observability/posthog-migration.md)).

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `POSTHOG_HOST` | No | _(unset)_ | PostHog ingestion host (e.g. `https://eu.i.posthog.com`) for the Python backend roles (chat, api, workers): error tracking for caught-and-logged exceptions (`packages/agent/src/agent/observability/posthog_client.py`). Both this and the token must be set, or the backend sends nothing. On Kubernetes it is set from `grid-oib:posthogHost`. aiq-agent, aiq-api, agent-worker, ingest-worker. |
| `POSTHOG_PROJECT_TOKEN` | No | _(unset)_ | Public PostHog project token (`phc_…`), plain config like its frontend twin. Same fail-open behaviour as `POSTHOG_HOST`. On Kubernetes it is set from `grid-oib:posthogProjectToken`. |
| `POSTHOG_DEPLOYMENT` | No | _(unset)_ | The Pulumi stack (`prod`, `dev`), the value the OTel collector stamps as `deployment.environment.name`. Sent as the `deployment` super property on every PostHog event and as the `deployment:<stack>` tag on every Langfuse trace, so production is told from staging without a host list. Set by Pulumi on the frontend and bff-jobs (always; the BFF passes it to the browser) and on the Python tiers beside the pair above. Unset or blank, events and traces carry neither. |
| `POSTHOG_RELEASE_ID` | No | _(unset)_ | The PostHog release id of the running backend image, read by posthog-python itself and sent as `$release_id` on every event, so error tracking links an exception to its release. It is the id `PostHog/resolve-release` prints (not a commit sha). The staging deploy resolves it per run for release `grid-agent` at the backend image's commit and sets `grid-oib:posthogReleaseId`; Pulumi injects it beside the pair above, never alone. Unset, events carry no release. aiq-agent, aiq-api, agent-worker, ingest-worker. |

On Kubernetes every PostHog pair is on by default: `grid-oib:posthogHost` and `grid-oib:posthogProjectToken` default to the platform's EU project (`POSTHOG_DEFAULT_HOST` and `POSTHOG_DEFAULT_PROJECT_TOKEN` in `deploy/pulumi/src/config/posthog.ts`), so staging and production both send, told apart by each event's `environment`. A stack opts out with `grid-oib:posthogHost: ""`. Compose and a local `bun dev` still need the variables set by hand, so a developer's machine sends nothing by accident.

The collector's WARN-and-above log pipeline to PostHog Logs is not an environment variable. It is the stack key `grid-oib:posthogLogsEnabled` (default true), and it needs `posthogHost`, `posthogProjectToken` and the observability tier ([`kubernetes.md`](kubernetes.md) §9). The metrics pipeline to PostHog Metrics, and the per-node agents that feed it, are the stack key `grid-oib:posthogMetricsEnabled` (default true), with the same three dependencies. The BFF's request traces to PostHog Tracing are the stack key `posthogTracesEnabled` (default true), with the same three as well; the BFF itself needs nothing new, it records spans whenever `OTEL_EXPORTER_OTLP_ENDPOINT` is set.

## Prompt management (Langfuse)

The static half of the agent's system prompt — the platform prompt — is authored
and versioned in Langfuse and PULLED by the agent at render time
(`packages/agent/src/agent/common/prompt_store.py`). `prompts/chat_static.md` in the
image is the bundled fallback, and nothing here ever writes to Langfuse. The
architecture section is `docs/architecture/backend-deep-dive.md` §Prompts.

Availability is a flag AND a capability, in the sense of
`docs/contributing/code-conventions.md`: the flag is the product decision, the
keys are the dependency. Both must be present or the bundled fallback is
rendered with no network touched at all.

The keys are the SAME Langfuse project keys the trace exporter already uses
(`public-key` / `secret-key` in the Langfuse Secret,
`deploy/pulumi/src/platform/langfuse.ts`), under Langfuse's own env names
because its SDK reads them. Pulumi injects them into the chat, api and
agent-worker tiers wherever the Langfuse tier is deployed, for the agent's
scores ("Agent evaluation scores" below). That supplies the capability only: the prompt
store stays on the bundled file until `LANGFUSE_PROMPTS_ENABLED` is set.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `LANGFUSE_PROMPTS_ENABLED` | No | unset (off) | When truthy (`1`/`true`/`yes`/`on`), the agent serves the platform prompt from Langfuse instead of the bundled file. Off by default: it decides whether a remote store may be the authority for the text the fleet reasons with, which is a product decision rather than a performance knob. With it off, no client is built and no request is made. Before turning it on for an environment, publish the committed prompt to the label it serves (`task prompts:push -- --label <label> --apply`), and again with every deploy that changes `chat_static_deep.md`: the fleet renders what the label holds, not what the image carries. Backend (aiq-agent) and agent-worker services. |
| `LANGFUSE_PUBLIC_KEY` | No | unset | Langfuse project public key. Half of the capability: without both keys the store logs once and serves the bundled prompt. Also read by `task prompts:pull` and `task prompts:push`, and by the frontend (BFF) for answer-feedback scores, see below. |
| `LANGFUSE_SECRET_KEY` | No | unset | Langfuse project secret key. See above. |
| `LANGFUSE_HOST` | No | `https://cloud.langfuse.com` (agent); none (frontend) | Base URL of the Langfuse API. Self-hosted deployments set this to their own Langfuse web tier; the Python SDK's default is Langfuse Cloud, which is not where a self-hosted stack's prompts are. The frontend has NO default: without it, answer-feedback scoring is off, so keys alone can never send votes to Langfuse Cloud. |
| `LANGFUSE_PROMPT_LABEL` | No | `production` | Which Langfuse label the fleet serves. `production` is what runs; other labels exist for experiments, and pointing a deployment at one is how an experiment is run without touching what everyone else gets. |
| `LANGFUSE_PROMPT_CACHE_TTL_SECONDS` | No | `60` | How long a fetched version is served before the SDK refreshes it in the background (stale-while-revalidate: the turn is served immediately from cache either way). Also the window for which a FAILED fetch is not retried, which is what keeps a Langfuse outage from costing a network attempt on every turn. A change in Langfuse therefore reaches the fleet within this many seconds, not instantly. |

## Trace deletion (Langfuse, purger and `bff-jobs`, ADR-0044)

Langfuse keeps every prompt and answer a turn produced, and its automatic
retention is Enterprise-only, so two of the agent's own workers delete traces
through Langfuse's public API (`apps/workspace/workers/langfuse-traces.js`): the
**purger** deletes the traces of a conversation it erases (a chat's own erasure,
and every chat of a purged project), and the **`bff-jobs` worker** (its `conversation-trace-erasure` and `trace-retention` Hatchet tasks) deletes the traces of chats the BFF erased in the delete
request, and traces older than the retention window once a day. Both read the SAME three variables as
the prompt-management section above, with one difference: there is **no default
host**. All three must be set or the step is a logged no-op, because a deletion
sent to Langfuse Cloud, the SDK's default, would be the wrong place.
`deploy/pulumi` injects them on both Deployments from the Langfuse Secret
whenever the Langfuse tier is deployed; Compose does not (nothing sends traces
there, see ADR-0044), so they stay unset and both steps no-op.

The Langfuse behind them runs Langfuse v4 writing events only (`events_only`,
fixed in `deploy/pulumi/src/platform/langfuse.ts`): the traces are found
through `GET /api/public/v2/observations`, which answers 404 on a v3 or
`legacy` Langfuse.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `LANGFUSE_HOST` | No | unset (step off) | Base URL of the Langfuse web tier, for the purger and the `bff-jobs` worker (Pulumi: `http://langfuse-web:3000`). |
| `LANGFUSE_PUBLIC_KEY` | No | unset (step off) | Langfuse project public key (HTTP Basic user). Purger and `bff-jobs` worker. |
| `LANGFUSE_SECRET_KEY` | No | unset (step off) | Langfuse project secret key (HTTP Basic password). Purger and `bff-jobs` worker. |
| `TRACE_RETENTION_DAYS` | No | `30` | How long a trace lives before the daily `trace-retention` task asks Langfuse to delete it. Never below `3`, Langfuse's own minimum: a smaller number, zero, or text is corrected (to 3, or to the default) and the boot line says so. Each run sends at most 50 delete batches of 1,000 traces and stops after two minutes, so a backlog drains over days. `bff-jobs` worker. |

## Answer feedback scores (Langfuse)

Every thumbs-up or thumbs-down a user leaves on an answer is also written to
Langfuse, by the frontend (BFF) server side, as a `user-feedback` score on the
trace that produced the answer (ADR-0044, Amendment 3;
`apps/workspace/bff/langfuse/`). A down-vote adds a categorical
`user-feedback-reason` score (the reason key, `other` when none was chosen) and
puts the trace in the `answer-review` annotation queue, if `task
langfuse:provision` has created it. A retracted vote deletes its scores, and a
re-vote to up deletes the reason score. The platform answer-feedback view links
each rated turn to its trace.

Capability only, read per call, and a silent no-op when anything is missing.
Pulumi injects all five into the frontend only where the Langfuse tier is
deployed (`frontendLangfuseEnv` in `deploy/pulumi/src/platform/langfuse.ts`),
the keys by reference to the `langfuse-secrets` Secret; Compose sets none.
The bff-jobs pool, whose environment is otherwise the frontend's, gets none of
the five (`BFF_JOBS_WITHHELD` in `deploy/pulumi/src/app/config.ts`): only the
request path scores a vote, and no NetworkPolicy admits that pool to Langfuse.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY` | No | unset | The same project keys the trace exporter uses (rows above). Both, plus `LANGFUSE_HOST`, turn scoring on. Frontend. |
| `LANGFUSE_HOST` | No | unset | The Langfuse API the BFF writes scores to: the in-cluster web Service (`http://langfuse-web:3000`), which the `allow-frontend-to-langfuse` NetworkPolicy opens to the frontend pods. Not the public host: that one sits behind the edge's OIDC gate. Frontend. |
| `LANGFUSE_PUBLIC_URL` | No | unset | Browser-facing origin of the Langfuse UI (`https://langfuse.<domain>`), for the trace and project links in the platform answer-feedback view (`turns[].langfuseTraceUrl`, `langfuse.projectUrl`). Without it, or without `LANGFUSE_PROJECT_ID`, both are null. Frontend. |
| `LANGFUSE_PROJECT_ID` | No | unset | The Langfuse project id the traces and scores live in; Pulumi passes `langfuseProjectId` (default `grid-oib`), the id headless initialisation created. Frontend. |

## Agent evaluation scores (Langfuse, ADR-0089)

The agent writes the checks every answer passes through (citation
verification, the quote check, card repair, the confidence cap) as scores on
the turn's trace, through `POST /api/public/scores`
(`packages/agent/src/agent/observability/langfuse_scores.py`). Capability only: without the
host and both keys every call is a no-op. Pulumi injects all three into the chat
(`aiq-agent`), api (`aiq-api`) and research-worker (`agent-worker`) tiers only
where the Langfuse tier is deployed (`langfuseApiEnv` in
`deploy/pulumi/src/app/config.ts`), the keys by reference to the
`langfuse-secrets` Secret, and folds the keys into those pods' rollout checksum
so a rotation restarts them. The ingest worker gets none of them. Compose sets
none.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `LANGFUSE_HOST` | No | unset | The in-cluster web Service (`http://langfuse-web:3000`), which the `allow-backend-to-langfuse` NetworkPolicy opens to the three backend tiers. Also the host the prompt store uses (section above). aiq-agent, aiq-api, agent-worker. |
| `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY` | No | unset | The project keys the trace exporter and the BFF use (`public-key` / `secret-key` in `langfuse-secrets`). aiq-agent, aiq-api, agent-worker. |

## Langfuse web tier: default membership (Kubernetes/Pulumi-injected)

Set on `langfuse-web` only, by `langfuseDefaultMembershipEnv` in
`deploy/pulumi/src/platform/langfuse.ts`. Upstream's automated access
provisioning
(<https://langfuse.com/self-hosting/administration/automated-access-provisioning>):
when Langfuse creates an account, or first links an SSO identity to one, it adds
the user to these with these roles. Existing memberships are never changed, so a
promotion made in the Langfuse UI survives every deploy. Compose sets none (it
has no SSO).

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `LANGFUSE_DEFAULT_ORG_ID` | No | Pulumi: `langfuseOrgId` (`grid`) | The seeded organization a new user joins. |
| `LANGFUSE_DEFAULT_ORG_ROLE` | No | Pulumi: `langfuseDefaultRole` (`VIEWER`) | `OWNER`, `ADMIN`, `MEMBER`, `VIEWER` or `NONE`; Langfuse refuses to start on anything else, so `loadConfig` refuses it first. In OSS Langfuse this is the role that decides access, because project-level roles are an Enterprise entitlement. |
| `LANGFUSE_DEFAULT_PROJECT_ID` | No | Pulumi: `langfuseProjectId` (`grid-oib`) | The seeded project a new user joins. Not set when the role is `NONE`. |
| `LANGFUSE_DEFAULT_PROJECT_ROLE` | No | Pulumi: same as the org role | `OWNER`, `ADMIN`, `MEMBER` or `VIEWER` (no `NONE`). Only takes effect with the Enterprise project-roles entitlement; not set when the role is `NONE`. |

## Data-tier authentication (Kubernetes/Pulumi-injected)

Set by the Pulumi stack on infrastructure containers, not on any first-party
service and not in `deploy/.env`. Listed because they are the other half of the
`REDIS_URL` above: they are what the *server* checks the URL's password
against. Both arrive by `secretKeyRef` — never as a container argument, since a
pod spec is readable by anything with `get pod` in the namespace.

| Variable | Container | Description |
|----------|-----------|-------------|
| `DFLY_requirepass` | both Dragonfly instances (`dragonfly`, `dragonfly-ratelimit`) | Dragonfly's `--requirepass` supplied as an env var. `DFLY_<flag>` is **case sensitive** and must be spelled exactly like this; the older `DFLY_PASSWORD` is deprecated and makes Dragonfly exit fatally. Sourced from the Secret `<instance>-auth`, whose contents are hashed onto the pod template so a rotation is a rolling update rather than a silent split-brain between the server and its consumers. Set from `grid-oib:dragonflyPassword` / `grid-oib:rateLimitStorePassword`, which must differ. |
| `QDRANT__SERVICE__ALT_API_KEY` | every Qdrant peer (`qdrant` StatefulSet), only while `grid-oib:qdrantAltApiKey` is set | A second read-write key the peers accept on the API and on p2p (`enforce_internal_auth`), for the length of a key rotation (`docs/deployment/qdrant-runbook.md`, "Rotate the API key"). From the `alt-api-key` entry of the `qdrant-credentials` Secret, whose checksum rolls the peers when it appears and when it goes. Must differ from the read-only key. |
| `S3_SECRET_KEY` | the `qdrant-snapshot` CronJob | The `grid-qdrant` snapshot identity's secret, from `qdrant-credentials` (`s3-secret-key`), with which the job's curl SigV4-signs the upload of the alias record (`aliases/aliases-<timestamp>.json`) and its expiry. The non-secret rest of the same job's env: `S3_ENDPOINT` (the in-cluster SeaweedFS S3 endpoint Qdrant uploads to), `S3_BUCKET` (`qdrant-snapshots`), `S3_REGION`, `S3_ACCESS_KEY` (`grid-oib:qdrantS3AccessKey`) and `ALIASES_PREFIX` (`aliases/`). |
| `REDIS_AUTH` | Envoy Gateway's rate limit service (`envoy-gateway-system`) | The counter store's password, read by upstream `envoyproxy/ratelimit`. It cannot travel in the URL: Envoy Gateway's `RateLimitRedisSettings` has only `url`, `urlRef` and `tls`, and renders `url` into `REDIS_URL` as a bare `host:port` dial address, not a URI. Injected through `provider.kubernetes.rateLimitDeployment.container.env` from the Secret `grid-ratelimit-redis-auth` in that namespace. A mismatch is **fail-open** — rate limits stop enforcing, traffic keeps flowing. |

## Qdrant peer configuration (Kubernetes/Pulumi-injected)

Qdrant's own settings, as `QDRANT__<SECTION>__<KEY>` env on the `qdrant`
StatefulSet (`qdrantEnv` in `deploy/pulumi/src/data/qdrant.ts`). Listed here
are the ones operators change or meet; the rest are in that function.

| Variable | Value | Description |
|----------|-------|-------------|
| `QDRANT__SERVICE__METRICS_PORT` | `6336` | `service.metrics_port`: a listener serving `/metrics` and nothing else, without the API key (every other path 404). The OTel collector scrapes each peer there (`allow-collector-to-qdrant-metrics`); on 6333 the same path answers 401 without a key. |
| `QDRANT__STORAGE__QUOTAS__ENABLED`, `..._MAX_RESIDENT_MEMORY_PERCENT`, `..._MAX_DISK_USAGE_PERCENT` | `true`, `grid-oib:qdrantQuotaMemoryPercent` (90), `grid-oib:qdrantQuotaDiskPercent` (85) | Above either, a peer refuses writes with HTTP 507 and reports `quota_exceeded{resource}`. Seeds the quota manager on a cluster's first start only; afterwards `PUT /quotas` changes it. The Compose `qdrant` service sets the same, from `QDRANT_QUOTA_MEMORY_PERCENT` (90) and `QDRANT_QUOTA_DISK_PERCENT` (85), and its metrics port too. |
| `QDRANT__STORAGE__LOW_MEMORY_MODE` | `grid-oib:qdrantLowMemoryMode`, unset by default | `no_resident` or `no_populate`: load segments without making them resident, to get a peer that OOMs while loading back up. Recovery only; remove it afterwards. An unknown value stops the peer at start, so the config refuses one. |

---

## Hatchet client (ADR-0150)

Every background job runs on Hatchet. These are the SDKs' own variables (Python `hatchet-sdk`, TypeScript `@hatchet-dev/typescript-sdk`), read by every tier that starts or runs a Hatchet run. In Kubernetes they are set on every tier built from `backendEnv` or `frontendEnv` (`deploy/pulumi/src/app/hatchet-env.ts`): chat, api, agent-worker, ingest-worker, frontend and bff-jobs. Runbook: [`hatchet.md`](hatchet.md).

| Variable | Required | Default (Kubernetes) | Default (Compose `hatchet` profile) | Description |
|---|---|---|---|---|
| `HATCHET_CLIENT_TOKEN` | Yes | from the Secret `hatchet-client-token` (key `HATCHET_CLIENT_TOKEN`), copied from the chart's worker-token Job by `hatchet-token-sync` | — (create one in the dashboard, see `hatchet.md`) | The tenant API token the SDK authenticates with. It also carries the engine's addresses, which the next variable overrides. Optional on the pod (`secretKeyRef.optional`), so a Job that never starts a run is not blocked; the long-running tiers are ordered after the copy. |
| `HATCHET_CLIENT_HOST_PORT` | Yes | `hatchet-grpc.background-work.svc.cluster.local:7070` | `hatchet-lite:7077` | The engine's gRPC address. |
| `HATCHET_CLIENT_SERVER_URL` | Yes | `http://hatchet-api.background-work.svc.cluster.local:8080` | `http://hatchet-lite:8888` | The REST API's base URL, as the Python SDK reads it: scheduled runs, crons, cancels and pausing a workflow go there, not over gRPC. Unset, the SDK takes the token's `server_url` claim, which is the dashboard's `http://localhost:…` and fails in every container. |
| `HATCHET_CLIENT_API_URL` | Yes | `http://hatchet-api.background-work.svc.cluster.local:8080` | `http://hatchet-lite:8888` | The same URL under the TypeScript SDK's name (`@hatchet-dev/typescript-sdk`, read by the frontend and bff-jobs), with the same fallback to the token's localhost. |
| `HATCHET_CLIENT_TLS_STRATEGY` | Yes | `none` | `none` | `none` inside the cluster: the engine serves plaintext gRPC there, and the `background-work` NetworkPolicies bound who connects. |
| `HATCHET_CLIENT_NAMESPACE` | No | the Pulumi stack name (`dev`, `prod`) | `local` | Prefix the SDKs put before every workflow name (lower-cased, with `_`). The KEDA triggers count the backlog under it (`hatchetBacklogQuery`), so it must be the same on every tier of a stack. |

## Notes

- **Placeholder values**: The `.env.example` file contains commented-out optional variables. The `.env` file contains actual development keys.
- **Docker networking**: In Docker Compose, services communicate over the internal `app` bridge network. Variables like `BACKEND_URL=http://api:8000`, `BACKEND_CHAT_URL=http://chat:8000` and `SEAWEED_ENDPOINT=http://seaweedfs:8333` use Docker DNS resolution.
- **SeaweedFS credentials**: The SeaweedFS credentials are currently hardcoded in `docker-compose.yaml` for all three services that use them. For production, these should be externalized to the `.env` file.

## Model Configuration & Budgets (frontend)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `OPENROUTER_API_KEY` | No | — | Frontend container: authenticates the OpenRouter model-catalog fetch for the org model-config picker/validation (catalog also works unauthenticated). Same key the backend uses for LLM calls. |
| `OPENROUTER_BASE_URL` | No (yes with `RESIDENCY_CELL`) | `https://openrouter.ai/api/v1` | Base URL of every chat model in `configs/config_oib_openrouter.yml` and of the BFF's model catalog. Inside an EU cell, `https://eu.openrouter.ai/api/v1` (OpenRouter Business/Enterprise). |
| `BUDGET_EUR_PER_USD` | — | — | **Removed** (ADR-0053). Nothing converts currency any more: cost is shown in USD as OpenRouter charges it, tenants see credits, and the margin and credit price are set under Platform → Overview → Price list. Setting the variable has no effect. |
| `BYOK_SECRET_BACKEND` | No | `vault` when `WORKOS_API_KEY` is set, else `local` | BYOK key store (ADR-0022). `vault` uses WorkOS Vault; `local` encrypts with AES-256-GCM under `BYOK_LOCAL_KEK`. Frontend service. |
| `BYOK_LOCAL_KEK` | Required when `BYOK_SECRET_BACKEND=local` | — | 32-byte base64 key-encryption key (`openssl rand -base64 32`) for the `local` BYOK backend. Frontend service. |
| `BYOK_ALLOW_PRIVATE_BASE_URLS` | No | `false` | `true` lets org admins point BYOK base URLs at private-network hosts, for self-hosted OpenAI-compatible gateways. Frontend service. |

Org budget defaults (until an admin sets explicit limits): €10/day and
€100/month — constants in `apps/workspace/bff/budgets/service.ts`, not env
vars. See `docs/architecture/usage-budgets.md`.

## Platform Tier (frontend, ADR-0016)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `PLATFORM_OWNER_EMAILS` | No | — | Break-glass bootstrap: comma-separated emails treated as platform owner even without the WorkOS platform-org membership. For first-run in a fresh environment; keep empty in steady state. |
| `PLATFORM_ORG_EXTERNAL_ID` | No | `grid-platform` | External id of the GRID Platform organization in WorkOS. |
| `LANDING_URL` | No | — | Base URL of the public website (Astro, `apps/website`) that replaces the retired in-app marketing page. The signed-out root redirect (`/`) points here — but only when `REQUIRE_AUTH=true` (the redirect lives inside the `isAuthRequired()` branch of `apps/workspace/app/page.tsx`; with auth off, `/` always goes to `/app/projects`). Unset falls back to the WorkOS sign-in URL. Set by the Kubernetes deployment from `ingress.webDomain`. **`/?sign-in` bypasses this bounce and goes to WorkOS** — the landing site's sign-in link hands off through it (the `/sign-in` endpoint on the landing site redirects here), or the button would return the visitor to the landing site and the app has no reachable entry point. It is also the origin of every link the app makes into the website (`configuredPublicSiteOrigin`, `apps/workspace/bff/public-site.ts`): the help and privacy links in the bounce text a refused sender of project mail reads (`rejectText`, `contracts/inbound-mail-contract.json`), and the address dialog's „Anleitung“ and DKIM help links, handed to the browser at runtime as `AppConfig.publicSiteUrl`. Only `http(s)://host[:port]` of at most 64 characters counts (trimmed, trailing slashes dropped); otherwise, or unset, the bounce carries no links and the UI shows none. The inbound-mail Email Worker gets the same value as its `LANDING_URL` binding (`webOrigin` in `deploy/pulumi/src/config/ingress.ts`, one value for both), so the bounce the Worker sends and the BFF's agree byte for byte. Its host is also where the proxy keeps the website's `signed_in` cookie (the website's header then says "Open app"), when the app's public host (`WORKOS_REDIRECT_URI`) is that host or a subdomain of it; otherwise, or when unset, no such cookie is written ([authentication flow](../technical-reference/authentication-flow.md#the-websites-signed_in-cookie)). |
| `DISABLE_SELF_SERVE_ORGS` | No | `false` | `true` makes the platform invite-only: fresh users can no longer self-create organizations (403 `self-serve-disabled`). |
| `KNOWLEDGE_SINGLE_OPERATOR` | No | `false` | `true` lets one platform operator review, approve alone and publish a knowledge change request: the author's own verdicts (`sourceChecked` included) count, and an override approval is audited and marked `single` with no second review due. Read only by `bff/base-knowledge/platform/single-operator.ts`, which sets `knowledge.single_operator` in each change request transaction for migration 0233's triggers. Set by the dev stack (its `knowledgeSingleOperator` key, the owner's decision of 2026-11-11), and on every stack by the knowledge carry Job on its own pod alone (ADR-0181, `deploy/pulumi/src/app/knowledge-carry-job.ts`); prod's frontend and workers keep four eyes and never set it. Anything but `true` is off. |
| `KNOWLEDGE_CARRY_DEPLOYMENT` | Carry Job | — | The stack the knowledge carry Job runs on (`pulumi.getStack()`, e.g. `prod`). Read only by `apps/workspace/scripts/knowledge-carry.ts` (ADR-0181): on the stack the bundles came from (the manifest's `sourceDeployment`, `dev`) the carry writes nothing and logs whether stable still equals each bundle. Unset refuses the run. |
| `KNOWLEDGE_CARRY_PROMOTION` | Carry Job | — | What the carried requests' `carried_from.promotion` and approval reason name as the promotion: `image <imageTag>`, set by the Job. Unset refuses the run. |
| `KNOWLEDGE_CARRY_WAIT_MINUTES` | No | `30` | How long the knowledge carry waits per country for the base corpus to ingest every carried text with the country's mark before it fails. Set by the Job (`CARRY_WAIT_MINUTES`). |
| `KNOWLEDGE_CARRY_DIR` | No | `config/knowledge-releases` (under the working directory) | Where the knowledge carry reads `manifest.json` and the bundles. The image copies them to `/app/config/knowledge-releases`; set it only to run the carry elsewhere. |

## Project Authorization (frontend)

Tune the per-project FGA authorization path (`lib/authz/projects.ts`), the WorkOS round-trips that are unique to the project save / summary / consistency-check flows (a normal chat-message persistence POST does no FGA call).

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `AUTHZ_SLOW_CALL_MS` | No | `2000` | Threshold (ms) above which a WorkOS authorization call on the project-authz path is logged as slow (`[WorkOS] slow call: …`), so a production stall names the exact leg instead of an anonymous hang. The fast path stays silent. `0` disables the warning. |
| `AUTHZ_CACHE_TTL_MS` | No | `30000` | Caches per-resource FGA answers, a membership's effective permissions on one resource (`listEffectivePermissionsByExternalId`, `lib/authz/resource-check.ts`), for this many ms in the shared cache (Redis/Dragonfly, fail-open), and, for the same period, the levels a membership's folder roles give in a project (`heldFolderLevels` in `lib/authz/folder-roles.ts`, ADR-0097; a lookup that fails is not cached and clears nothing). Cuts the WorkOS round-trips each websocket upgrade, save, summary and consistency-check makes down to zero on a cache hit. A project-role change made in the product (the members form, the agent's members operations) is seen on the person's next request: it starts a new generation of that membership's cached answers (`forgetResourceGrants`), and the access dialog does the same for a folder's list. **Security tradeoff:** a change made outside the product (the WorkOS dashboard, a directory sync) propagates up to TTL later — keep it short (30000–60000, matching the 30s feature-flag cache). The org **tenancy** check is never cached (runs every request), so a project can never be served cross-org from cache, and org-admin bypass is unaffected. `0` switches the cache off for a deployment that cannot accept a ≤TTL lag on such changes. |
| `BIM_MAX_IFC_BYTES` | No | `262144000` (250 MB) | **Three** limits in one number, so they cannot disagree about the same file: the upload ceiling for a `.ifc`, the largest file the BFF will extract, and — via `next.config.ts` — the server's request-body ceiling (`proxyClientMaxBodySize`, `serverActions.bodySizeLimit`), which is `max(FILE_UPLOAD_MAX_SIZE_MB, BIM_MAX_IFC_BYTES)`. That last one matters: when the transport limit followed the 100 MB document figure instead, a 149 MB model passed both validators and was then cut off in front of the handler, so `request.formData()` threw `TypeError: Failed to parse body as FormData` — an unhandled 500 naming neither the file nor a size. Deliberately independent of `FILE_UPLOAD_MAX_SIZE_MB` (100 MB), which is sized for documents; an Einreichung model is routinely 50–500 MB. Parsing runs in the Node process and allocates several times the file's own size, so raise this only alongside moving extraction out of the request process (ADR-0045). The batch total-size limit is also lifted to this value for a batch that carries a model, so one legal model cannot fail a limit it could never satisfy. |
| `BIM_ELEMENT_LIMIT` | No | `200000` | Cap on `bim_elements` rows written per model. The summary's counts and totals stay EXACT above the cap (they are computed while walking, before it applies); only the per-element rows stop, and `summary.truncatedAt` records it so every surface says so out loud. |
| `BIM_SPATIAL_MAX_MODEL_BYTES` | No | derived (see note) | Largest model the `ifc_measure` **geometry** engine will read into memory on the `aiq-agent` tier. Unset, it is derived at import from the memory the container actually has — cgroup v2 (`/sys/fs/cgroup/memory.max`), then v1, then the host — as `half the limit ÷ 20`, clamped to 16 MB–512 MB. The 20 is the LOW end of IfcOpenShell's measured resident footprint, which runs **20×–143× the file size** and tracks geometric complexity rather than bytes (2.3 MB of sample house occupies 47 MB; a 151 MB Revit export peaked at 5.3 GB). Two consequences worth stating: `os.sysconf` is deliberately not the first source, because inside a limited pod it reports the HOST's RAM and would size a 2 GB pod's ceiling for a 128 GB node — an OOM kill that takes the conversation with it and logs nothing useful; and the gate is **necessary, not sufficient** — a file under the ceiling may still be too complex, while one over it certainly is. Set this explicitly on a dedicated worker sized for large models, but it cannot lift the engine's own fixed limit of 64 MiB (`MAX_FILE_BYTES` in `packages/ifc-spatial-py/src/ifc_spatial/model.py`): a larger file passes this gate, is downloaded and is then refused by the engine. Refused at either limit, a model is reported to the user as a fact about the **file** (`ModelTooLargeError`), never as a service outage, and `ifc_query` keeps answering metadata questions about it because that path reads the extracted index and never the bytes. |

## Landing Site (web tier, Kubernetes/Pulumi-injected)

The public website (`apps/website`, Astro) carries two secrets when the stack has
the CMS (ADR-0155), its API key and the bearer it accepts from the CMS; its other deployment knobs are where
sign-in hands off and whether PostHog web analytics loads (ADR-0100). One image serves every stack —
the app host is resolved at request time, never baked into the prerendered
HTML (a baked host is how prod once linked at the dev app).

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `PUBLIC_APP_URL` | No | `https://app.<identity.domain>` | Base URL of the app that the sign-in hand-off targets. Read at **runtime**, never at build time, by the website's `/sign-in` endpoint (302 to `/?sign-in` there, which opens the app for a browser with a session; to `/api/auth/signin` with `loginHint` when the login form passed an e-mail). It is a server endpoint in an otherwise static site, so a change takes effect on restart with no rebuild. Injected by the Kubernetes deployment from `ingress.appDomain`. Unset falls back to prod, matching `LANDING_URL`'s fail-safe rule on the app side. |
| `PUBLIC_SITE_URL` | No | `https://<prod baseDomain>` | The address the website is served from, for canonical URLs, sitemap, hreflang and Open Graph, baked at build time (`src/lib/site-url.mjs`). CI passes the prod stack's `baseDomain` (`ci/image_inputs.py build-args web`, part of the image hash); a local build reads the same key; only with neither does it fall back to `identity.json`'s domain. Prod on purpose: dev canonicalizing to prod is harmless — dev should not be indexed anyway. |
| `PUBLIC_POSTHOG_HOST` | No | _(unset)_ | PostHog ingestion host (e.g. `https://eu.i.posthog.com`) for the landing site's web analytics. Read at request time by `/web-analytics.js`, never baked into the prerendered pages. Unset (or unset token): the script is empty and the browser contacts nobody. On Kubernetes, `grid-oib:posthogHost`. Web service. |
| `PUBLIC_POSTHOG_PROJECT_TOKEN` | No | _(unset)_ | Public project token (`phc_…`), plain config. Same runtime read and fail-open behaviour as `PUBLIC_POSTHOG_HOST`. On Kubernetes, `grid-oib:posthogProjectToken`. Web service. |
| `CMS_URL` | No | _(unset)_ | Where the website's server reads the blog from: the CMS, Payload (ADR-0155), inside the cluster `http://cms.cms.svc.cluster.local:3000`. Read at request time (`src/lib/cms.ts`, and the live preview's `src/lib/cms-preview.ts`). Unset, or without `CMS_API_KEY`: the blog serves the MDX fixtures in `src/content/blog`, which is how a local build, CI and every check run. Injected by the Kubernetes deployment when `cmsEnabled`. Web service. |
| `CMS_API_KEY` | With `CMS_URL` | _(unset)_ | **Secret.** The API key of the CMS's `website@robots.cms.invalid` user (role `website`: reads what is live, nothing else), sent as `Authorization: users API-Key <key>`. From the `web-cms` Secret; its value is the stack key `cmsWebsiteApiKey`, by default an HMAC of `pgAppPassword`, which the CMS sets on that user on start (`CMS_WEBSITE_API_KEY`). Web service. |
| `CMS_PUBLIC_URL` | No | `CMS_URL` | Where visitors' browsers load the CMS's images (covers, images in a post, in its sizes): `https://cms.<baseDomain>`. Its origin is added to the CSP's `img-src`, and is the only origin that may frame the blog's preview page (`frame-ancestors` on `/blog/preview/`). Web service. |
| `CMS_REVALIDATE_TOKEN` | No | _(unset)_ | **Secret.** The bearer `POST /api/cms/revalidate` accepts from the CMS when what is live changed; unset, that address answers 404. From the `web-cms` Secret (the stack key `cmsRevalidateToken`, by default an HMAC of `pgAppPassword`); the CMS holds the same value as `WEBSITE_REVALIDATE_TOKEN`. Web service. |

## The website's CMS (Payload, ADR-0155, Kubernetes/Pulumi-injected)

The CMS (`apps/cms`) reads these in `src/payload.config.ts` and the modules it
names. The deployment (`deploy/pulumi/src/platform/cms.ts`) sets them; the
secrets come from the `cms-env` Secret in namespace `cms`. Compose's `cms`
profile and `task cms:dev` set local values.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `CMS_PUBLIC_URL` | Yes | `http://localhost:3100` | `https://cms.<baseDomain>` (the stack key `cmsDomain` overrides): Payload's `serverURL`, the only origin its cookies are accepted from (`csrf`), and the host of the admin panel, the REST API and the MCP server (`/api/mcp`). Over https the session cookie is `Secure`. |
| `PAYLOAD_SECRET` | Yes | — | **Secret.** Signs sessions and encrypts API keys at rest; changing it invalidates every session and every API key's index. The stack key `cmsSecret`, by default an HMAC of `pgAppPassword`. |
| `DATABASE_URL` | Yes | — | **Secret.** Its own CloudNativePG cluster `cms-pg` (database and owner `cms`), `sslmode=verify-full` against the cluster's CA mounted at `/etc/cms-pg-ca/ca.crt`. The password is the stack key `cmsPgPassword` (HMAC default). Migrations are applied when the server starts. |
| `DATABASE_POOL_MAX` | No | `10` | Connections per pod; `cms-pg` allows 50. |
| `CMS_S3_BUCKET`, `CMS_S3_ENDPOINT`, `CMS_S3_REGION`, `CMS_S3_ACCESS_KEY_ID`, `CMS_S3_SECRET_ACCESS_KEY` | On Kubernetes | unset: files on local disk (`media/`) | The media library: bucket `cms-files` on the in-cluster SeaweedFS, as the S3 identity `cms`, scoped to that bucket alone, path-style. The secret key (**secret**) is the stack key `cmsS3SecretKey` (HMAC default). |
| `CMS_ADMIN_EMAIL` / `CMS_ADMIN_PASSWORD` | First start | — | The first administrator, created only while the CMS has none (`src/provision.ts`); behind the gate, the e-mail whose first visit makes an administrator rather than an editor (`src/auth/edge.ts`). The stack keys `cmsAdminEmail` (default `letsEncryptEmail`) and `cmsAdminPassword` (**secret**, HMAC default). |
| `CMS_EDGE_OIDC_ISSUER` | On Kubernetes | _(unset: password sign-in only)_ | The issuer of the token the edge gate forwards (the stack's `otelOidcIssuer`, the platform Connect application). Set, the CMS signs in whoever the gate let through from that token: its signature against `<issuer>/oauth2/jwks`, the `platform:organizations:view` scope, the e-mail from the token or `<issuer>/oauth2/userinfo` (`src/auth/edge.ts`). |
| `CMS_PLATFORM_MCP_API_KEY` | While the MCP gateway runs | _(unset)_ | **Secret.** The MCP key of the agent account `platform-mcp@robots.cms.invalid`, set on every start (`src/provision.ts`); the platform MCP gateway presents it at `/cms/mcp` from the Secret `cms-platform-mcp` in the app namespace. The stack key `cmsPlatformMcpApiKey`, HMAC default. |
| `CMS_WEBSITE_API_KEY` / `CMS_SOCIAL_HANDOFF_API_KEY` | No | _(unset)_ | **Secrets.** The API keys of the two robots, set on their users on every start (`src/provision.ts`); unset leaves the robot as it is. The stack keys `cmsWebsiteApiKey` (the website's `CMS_API_KEY`) and `cmsSocialHandoffApiKey`, HMAC defaults. |
| `WEBSITE_REVALIDATE_URL` / `WEBSITE_REVALIDATE_TOKEN` | No | _(unset)_ | Where the CMS posts when what is live changes (`http://web.<namespace>.svc.cluster.local:4321/api/cms/revalidate`) and its bearer (**secret**, the website's `CMS_REVALIDATE_TOKEN`). Unset: nothing is called, and the website's copy expires within 60 s. |
| `WEBSITE_PUBLIC_URL` / `CMS_PREVIEW_SECRET` | No | _(unset)_ | Where an editor's browser reaches the website (`https://<webDomain>`) and the key that signs live-preview links (**secret**, the stack key `cmsPreviewSecret`, HMAC default). Unset: no preview. |
| `CMS_JOBS_AUTORUN` | No | on | `false` stops the server from running the jobs queue (scheduled publishing, LinkedIn drafts) once a minute; the integration suite runs it by hand. |
| `NODE_ENV`, `PORT`, `HOSTNAME` | No | `production`, `3000`, `0.0.0.0` | Set by the image. |

The CMS's scripts read `DATABASE_URL` and `PAYLOAD_SECRET` (the import, through Payload's Local API), and `CMS_URL`, `CMS_SOCIAL_HANDOFF_API_KEY`, `CMS_DRAFTING_API_KEY`, `SITE_URL`, `CMS_PUBLIC_URL` and `BUFFER_API_KEY` (**secret**, the social hand-off's Buffer API key; not deployed yet). Each script's header says which it needs. `CMS_TEST_DATABASE_URL` and `CMS_TEST_PORT` are the integration suite's, set by `scripts/test-db.sh`.

## The code runner (`apps/code-runner`, Kubernetes/Pulumi-deployed)

The runner behind the agent's `execute` tool ([`apps/code-runner/README.md`](../../apps/code-runner/README.md))
reads these in `bin/server.mjs`. Its image sets each to its default; the deployment
(`deploy/pulumi/src/app/code-runner.ts`, only when `grid-oib:codeRunnerEnabled`) sets only
`BROWSER_RENDERER_ADDR`, when `grid-oib:browserRendererEnabled`, and mounts a memory-backed `emptyDir`
at `CODE_RUNNER_STORAGE_DIR`. It reads no platform variable and no secret.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `PORT` | No | `8080` | Where the front listens for `GET /health` and `POST /run`. The Service and the probes use 8080. |
| `HOST` | No | `0.0.0.0` | The address the front binds. |
| `CODE_RUNNER_SLOTS` | No | `4` | workerd processes, one run each, so the runs in flight per pod; a fifth concurrent run answers `503 busy`. Each slot holds about 84 MiB of its own memory idle and at most `CODE_RUNNER_SLOT_MEMORY_MIB` during a run, so size the pod's memory limit for the slots, or lower this and add replicas. |
| `CODE_RUNNER_SLOT_MEMORY_MIB` | No | `768` | Anonymous resident memory (`RssAnon`) one slot may hold during a run. Above it the run ends in `status: error` and the slot's workerd is restarted; a slot that ends any run above 128 MiB is restarted too. The pod's 4 GiB limit is sized for four slots at this cap ([the budget](../../apps/code-runner/README.md#memory-per-run)); raising it means raising that limit. |
| `CODE_RUNNER_STORAGE_DIR` | No | `/run/code-runner/do` | The Durable Object storage, one subdirectory per slot. Mount memory here (`emptyDir`, `medium: Memory`): a run's input and output files pass through it. |
| `BROWSER_RENDERER_ADDR` | No | _(unset)_; the `browser-renderer` Service's `clusterIP:9222` when `grid-oib:browserRendererEnabled` | Where a run's Puppeteer reaches the browser renderer (`bin/slot.mjs` hands it to workerd as `--external-addr`). Unset, `puppeteer.launch` answers "This runner has no browser" and the agent makes the PDF with Typst. |

## The browser renderer (`apps/browser-renderer`, Kubernetes/Pulumi-deployed)

The headless Chromium a code-runner run drives ([`apps/browser-renderer/README.md`](../../apps/browser-renderer/README.md))
reads these in `src/server.mjs`. The deployment (`deploy/pulumi/src/app/browser-renderer.ts`, only when
`grid-oib:browserRendererEnabled`) sets `PORT`, `BROWSER_RENDERER_SESSIONS` and `BROWSER_RENDERER_WORK_DIR`;
the image sets the others. It reads no platform variable and no secret.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `PORT`, `HOST` | No | `9222`, `0.0.0.0` | Where the front listens for `/health` and the DevTools session routes. |
| `BROWSER_RENDERER_CHROME` | No | `/app/chrome-headless-shell` (linked at build) | The `chrome-headless-shell` binary. |
| `BROWSER_RENDERER_SESSIONS` | No | `2`; Pulumi sets `grid-oib:browserRendererSessionsPerPod` | Browsers per pod at once; one more answers `503 busy`, and the run answers `busy`. |
| `BROWSER_RENDERER_WORK_DIR` | No | `/tmp/browser-renderer`, on the memory `emptyDir` at `/tmp` | Each browser's profile and the fontconfig cache, deleted with the session. |

## The file service (`apps/files`, Kubernetes/Pulumi-deployed)

The file service reads these in `service/src/config.rs` and refuses to start when a required one is
missing, naming every missing one. The deployment (`deploy/pulumi/src/app/files.ts`, only when
`grid-oib:filesEnabled`) sets them in `filesEnv`, one line per variable; compose sets them on the
`files` service (profile `files`).

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `FILES_DATABASE_URL` | Yes | Pulumi: the app database's direct owner URL (the Secret key `APP_MIGRATION_DATABASE_URL`) | Postgres. The service creates and migrates its schema `files` at start, under a session advisory lock, so the URL must not go through the transaction pooler. |
| `INTERNAL_API_TOKEN` | Yes | the stack's internal token | What a caller sends as `x-internal-token`, with the organisation as `x-organization-id`. |
| `FILES_S3_ENDPOINT`, `FILES_S3_BUCKET` | Yes | Pulumi: the SeaweedFS S3 Service and `grid-oib:seaweedfsBucket` | The object store and the bucket the web app's documents are in. |
| `FILES_S3_ACCESS_KEY`, `FILES_S3_SECRET_KEY` | Yes | Pulumi: the web app's write identity | The S3 identity. |
| `FILES_S3_REGION` | No | `us-east-1` | The region the requests are signed for. |
| `FILES_LISTEN` | No | `0.0.0.0:8700` | Where it listens; `GET /healthz` answers 204. |
| `FILES_AT_ONCE` | No | `8`; Pulumi sets `grid-oib:filesAtOnce` | Files one process works on at once. Its Postgres pool is this plus 4. |
| `FILES_MAX_BYTES` | No | `1073741824` | The largest file it accepts. |
| `FILES_LEASE_SECONDS` | No | `30` | How long a claim on a file's work holds without renewal; a stopped pod's work is free again after it. |
| `QDRANT_GRPC_URL` | Yes | Pulumi: the Qdrant Service's gRPC port; compose: `http://qdrant:6334` | The search index it writes passages to. `QDRANT_API_KEY`, `QDRANT_SHARD_NUMBER` and `QDRANT_REPLICATION_FACTOR` mean what they mean for the backend, which reads the same collections. |
| `REDIS_URL` | Yes | the stack's cache | Where it raises a scope's version after every change to the index, so the backend stops serving search results it cached for that scope. |
| `OPENROUTER_API_KEY` | Yes | Pulumi: the ingest key | The key it asks models and embeds with. `EMBED_API_KEY` replaces it for embedding, `VLM_API_KEY` for reading pages and documents, `DECISIONS_API_KEY` for the look at a page. `EMBED_BASE_URL`, `EMBED_MODEL` and `OPENROUTER_PREFERRED_PROVIDERS` mean what they mean for the backend. Model and base URL of the embedding must equal the backend's: the index refuses passages embedded with another pair. |
| `VLM_MODEL` | No | `openai/gpt-6-luna`; Pulumi: `grid-oib:vlmModel` | The one model that transcribes a scanned page, describes a drawing and reads the document's facts. `VLM_BASE_URL` (default `https://openrouter.ai/api/v1`) is where it is asked. A page of plain text asks no model. |
| `DECISIONS_IMAGE_MODEL` | No | `liquid/d1.3-ultra` | The decision model that looks at a page that is not plain text and says what it is and how to read it. `DECISIONS_URL` is its endpoint, for a mock or a proxy. |
| `LANGFUSE_HOST`, `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY` | No | unset: nothing is traced; Pulumi: the stack's Langfuse, where it is deployed | Where the trace `file-read` of every file read that asked a model goes ([`langfuse.md`](../observability/langfuse.md#a-file-read-by-the-file-service)). All three or none. `APP_ENV` is its environment, `GIT_SHA` (baked into the image) its release, `POSTHOG_DEPLOYMENT` its `deployment:<stack>` tag. |
| `FILES_CHANGES_URL` | No | unset: nothing is told | Where it posts every document whose state changed, with `x-internal-token`, at least once and with a growing `revision` per document. The web app listens at `POST /api/internal/files/changed` (`apps/workspace/app/api/internal/files/changed/route.ts`); unset, the web app learns a state only from its sweep of unsettled documents. |

## Renamed variables

No variable carries the product's name. Every variable that started `GRID_`, or `AIQ_` before that, is now read under the rest of its name: `GRID_MAX_ACTIVE_JOBS_PER_ORG` is `MAX_ACTIVE_JOBS_PER_ORG` (`docs/contributing/code-conventions.md#no-brand-names`). For one release both images still read an old name: the backend's entrypoint (`apps/agent-host/entrypoint.py`, `adopt_legacy_names`) and every Node process of the UI image (`apps/workspace/scripts/legacy-env-names.cjs`, loaded through `NODE_OPTIONS`) copy `GRID_X`, else `AIQ_X`, onto `X` when that is unset (with a deprecation warning, once the deployments themselves have moved to the new names), and the Compose files interpolate `${X:-${GRID_X:-${AIQ_X:-default}}}`. A name already set wins. The release after drops all of it.

Where the bare name would collide with a variable a library or the platform already reads, or would still carry the product's name, the variable took a name of its own:

| Old name | New name | Why not the bare name |
|---|---|---|
| `GRID_ROLE` | `PROCESS_ROLE` | `ROLE` is generic |
| `GRID_VERBOSE` | `AGENT_VERBOSE` | `VERBOSE` is read by build tools and shells |
| `GRID_LANGFUSE_TRACE_RETENTION_DAYS` | `TRACE_RETENTION_DAYS` | `LANGFUSE_` is the Langfuse SDK's and server's namespace |
| `GRID_PILOTI_ASK_MAX_SECONDS` | `AGENT_ASK_MAX_SECONDS` | the bare name still carries the product's name |

The earlier `AIQ_` to `GRID_` rename, for reference (each `AIQ_X` is now read as `X`, like its `GRID_X`):

| Old name | New name |
|---|---|
| `AIQ_CAPABILITY_GAP_LOG` | `GRID_CAPABILITY_GAP_LOG` |
| `AIQ_CHECKPOINT_DB` | `GRID_CHECKPOINT_DB` |
| `AIQ_CHROMA_DIR` | `GRID_CHROMA_DIR` |
| `AIQ_CHROMA_URL` | `GRID_CHROMA_URL` |
| `AIQ_COLLECTION_TTL_HOURS` | `GRID_COLLECTION_TTL_HOURS` |
| `AIQ_COLLECTION_VERSION_MEMO_SECONDS` | `GRID_COLLECTION_VERSION_MEMO_SECONDS` |
| `AIQ_DEEP_CHECKPOINT_DB` | `GRID_DEEP_CHECKPOINT_DB` |
| `AIQ_DEV_ENV` | `GRID_DEV_ENV` |
| `AIQ_DROP_OCR_NOISE` | `GRID_DROP_OCR_NOISE` |
| `AIQ_EMBED_API_KEY` | `GRID_EMBED_API_KEY` |
| `AIQ_EMBED_BASE_URL` | `GRID_EMBED_BASE_URL` |
| `AIQ_EMBED_BATCH_SIZE` | `GRID_EMBED_BATCH_SIZE` |
| `AIQ_EMBED_MODEL` | `GRID_EMBED_MODEL` |
| `AIQ_EMBED_TIMEOUT_SECONDS` | `GRID_EMBED_TIMEOUT_SECONDS` |
| `AIQ_EVAL_CHECKPOINT_DB` | `GRID_EVAL_CHECKPOINT_DB` |
| `AIQ_EXTERNAL_HOSTNAMES` | `GRID_EXTERNAL_HOSTNAMES` |
| `AIQ_EXTRACT_CHARTS` | `GRID_EXTRACT_CHARTS` |
| `AIQ_EXTRACT_IMAGES` | `GRID_EXTRACT_IMAGES` |
| `AIQ_EXTRACT_TABLES` | `GRID_EXTRACT_TABLES` |
| `AIQ_FILE_TRACKING_RETENTION_SECONDS` | `GRID_FILE_TRACKING_RETENTION_SECONDS` |
| `AIQ_HYBRID_RETRIEVAL` | `GRID_HYBRID_RETRIEVAL` |
| `AIQ_INGEST_MAX_PER_ORG` | `GRID_INGEST_MAX_PER_ORG` |
| `AIQ_INGEST_MAX_WORKERS` | `GRID_INGEST_MAX_WORKERS` |
| `AIQ_INGEST_PAGE_WINDOW` | `GRID_INGEST_PAGE_WINDOW` |
| `AIQ_JWT_AUDIENCE` | `GRID_JWT_AUDIENCE` |
| `AIQ_JWT_ISSUER` | `GRID_JWT_ISSUER` |
| `AIQ_LISTEN_DB_URL` | `GRID_LISTEN_DB_URL` |
| `AIQ_LOCK_DB_URL` | `GRID_LOCK_DB_URL` |
| `AIQ_MAX_IMAGES_PER_DOCUMENT` | `GRID_MAX_IMAGES_PER_DOCUMENT` |
| `AIQ_MAX_IMAGE_PIXELS` | `GRID_MAX_IMAGE_PIXELS` |
| `AIQ_MAX_OCR_PAGES` | `GRID_MAX_OCR_PAGES` |
| `AIQ_MAX_RENDERED_PAGES` | `GRID_MAX_RENDERED_PAGES` |
| `AIQ_OCR_MODEL` | `GRID_OCR_MODEL` |
| `AIQ_PAGE_RENDER_MAX_DIM` | `GRID_PAGE_RENDER_MAX_DIM` |
| `AIQ_PDF_PAGE_MAX_OBJECTS` | `GRID_PDF_PAGE_MAX_OBJECTS` |
| `AIQ_QDRANT_API_KEY` | `GRID_QDRANT_API_KEY` |
| `AIQ_QDRANT_READ_ONLY_API_KEY` | `GRID_QDRANT_READ_ONLY_API_KEY` |
| `AIQ_QDRANT_READ_ONLY_KEY` | `GRID_QDRANT_READ_ONLY_KEY` |
| `AIQ_QDRANT_REPLICATION_FACTOR` | `GRID_QDRANT_REPLICATION_FACTOR` |
| `AIQ_QDRANT_SHARD_NUMBER` | `GRID_QDRANT_SHARD_NUMBER` |
| `AIQ_QDRANT_TEST_URL` | `GRID_QDRANT_TEST_URL` |
| `AIQ_QDRANT_URL` | `GRID_QDRANT_URL` |
| `AIQ_QUERY_EMBED_CACHE_SIZE` | `GRID_QUERY_EMBED_CACHE_SIZE` |
| `AIQ_QUERY_EMBED_TIMEOUT_SECONDS` | `GRID_QUERY_EMBED_TIMEOUT_SECONDS` |
| `AIQ_RENDER_VISUAL_PAGES` | `GRID_RENDER_VISUAL_PAGES` |
| `AIQ_RERANKER_API_KEY` | `GRID_RERANKER_API_KEY` |
| `AIQ_RERANKER_BASE_URL` | `GRID_RERANKER_BASE_URL` |
| `AIQ_RERANKER_MAX_DOC_CHARS` | `GRID_RERANKER_MAX_DOC_CHARS` |
| `AIQ_RERANKER_MODEL` | `GRID_RERANKER_MODEL` |
| `AIQ_RERANKER_PROVIDER` | `GRID_RERANKER_PROVIDER` |
| `AIQ_RERANKER_TIMEOUT_SECONDS` | `GRID_RERANKER_TIMEOUT_SECONDS` |
| `AIQ_RETRIEVER_TOP_K` | `GRID_RETRIEVER_TOP_K` |
| `AIQ_STATIC_RESULT_CACHE_COLLECTIONS` | `GRID_STATIC_RESULT_CACHE_COLLECTIONS` |
| `AIQ_STATIC_RESULT_CACHE_TTL_SECONDS` | `GRID_STATIC_RESULT_CACHE_TTL_SECONDS` |
| `AIQ_SUMMARY_DB` | `GRID_SUMMARY_DB` |
| `AIQ_TEST_POSTGRES_REQUIRED` | `GRID_TEST_POSTGRES_REQUIRED` |
| `AIQ_TEST_POSTGRES_URL` | `GRID_TEST_POSTGRES_URL` |
| `AIQ_TRACE_CLIENT_ID_HMAC_SECRET` | `GRID_TRACE_CLIENT_ID_HMAC_SECRET` |
| `AIQ_TRACE_CLIENT_ID_MODE` | `GRID_TRACE_CLIENT_ID_MODE` |
| `AIQ_TRACE_CLIENT_IP_HEADERS` | `GRID_TRACE_CLIENT_IP_HEADERS` |
| `AIQ_TRACE_USER_IDENTITY_HMAC_SECRET` | `GRID_TRACE_USER_IDENTITY_HMAC_SECRET` |
| `AIQ_TRACE_USER_IDENTITY_MODE` | `GRID_TRACE_USER_IDENTITY_MODE` |
| `AIQ_TTL_CLEANUP_INTERVAL_SECONDS` | `GRID_TTL_CLEANUP_INTERVAL_SECONDS` |
| `AIQ_VECTOR_BACKEND` | `GRID_VECTOR_BACKEND` |
| `AIQ_VECTOR_IMPORT_PENDING` | `GRID_VECTOR_IMPORT_PENDING` |
| `AIQ_VERBOSE` | `GRID_VERBOSE` |
| `AIQ_VIEW_IMAGES_ENABLED` | `GRID_VIEW_IMAGES_ENABLED` |
| `AIQ_VISUAL_DOMAINS` | `GRID_VISUAL_DOMAINS` |
| `AIQ_VISUAL_PAGE_MIN_PATHS` | `GRID_VISUAL_PAGE_MIN_PATHS` |
| `AIQ_VISUAL_PAGE_MIN_TEXT_CHARS` | `GRID_VISUAL_PAGE_MIN_TEXT_CHARS` |
| `AIQ_VLM_API_KEY` | `GRID_VLM_API_KEY` |
| `AIQ_VLM_BASE_URL` | `GRID_VLM_BASE_URL` |
| `AIQ_VLM_BATCH_WORKERS` | `GRID_VLM_BATCH_WORKERS` |
| `AIQ_VLM_FLEET_CONCURRENCY` | `GRID_VLM_FLEET_CONCURRENCY` |
| `AIQ_VLM_MODEL` | `GRID_VLM_MODEL` |
| `AIQ_VLM_RATE_LIMIT_RETRIES` | `GRID_VLM_RATE_LIMIT_RETRIES` |
| `AIQ_VLM_SECOND_PASS_DELAY_SECONDS` | `GRID_VLM_SECOND_PASS_DELAY_SECONDS` |
| `AIQ_VLM_TIMEOUT_SECONDS` | `GRID_VLM_TIMEOUT_SECONDS` |
| `AIQ_VOCABULARY_PATH` | `GRID_VOCABULARY_PATH` |
