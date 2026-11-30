# ARCHOS documentation

ARCHOS is the workspace for architects: a planning office runs its work in it,
and ARCHOS, the agent, is a colleague in that office. [`VISION.md`](../VISION.md)
says what the product is and is not. This is everything written down about its
code, grouped by the question you arrived with. See the
[root README](../README.md) for the overview, and
[CONTRIBUTING.md](../CONTRIBUTING.md) for how to set up and ship a change.

## New here? Read these five, in order

1. [`architecture/where-is-what.md`](architecture/where-is-what.md) for the
   concept-to-path index: which module owns filing, ingest dispatch, the answer
   envelope, authz, tasks. Read it first, then grep only for what it misses.
2. [`architecture/system-overview.md`](architecture/system-overview.md) for what
   the system is, how the pieces fit, and what lives where in the checkout (§12).
3. [`../CONTRIBUTING.md`](../CONTRIBUTING.md) for setup, branching, the merge gate.
4. [`contributing/testing-and-verification.md`](contributing/testing-and-verification.md)
   for `task verify` and the traps behind it, and
   [`contributing/local-stack.md`](contributing/local-stack.md) to run the whole
   app on your machine, signed in, with one command (`task local:up`).
5. [`contributing/code-conventions.md`](contributing/code-conventions.md) for
   house rules that already cost somebody an afternoon, and
   [`adr/README.md`](adr/README.md) for the decisions and why they went that way.

A word you do not know: the domain language is in
[`../CONTEXT.md`](../CONTEXT.md), the engineering vocabulary in
[`glossary.md`](glossary.md).

## Where things live

| Directory | What lives there | Go there when |
|---|---|---|
| [`architecture/`](architecture/) | How the system actually works: deep dives, subsystem designs, living registers | You need to change a subsystem and want to know what it touches |
| [`adr/`](adr/) | Architecture decision records, numbered, with the reasoning | You are wondering why something is the way it is, or you are about to make a decision that is hard to reverse |
| [`contributing/`](contributing/) | How we work: conventions, obligations, quirks | You are shipping a change and want to do it the way this repo does |
| [`technical-reference/`](technical-reference/) | Mechanism reference: auth flow, chat flow, ingestion, WebSocket gateway | You need the exact shape of one mechanism |
| [`api/`](api/) | Route and protocol contracts | You are calling or changing an endpoint or a WebSocket message |
| [`database/`](database/) | Schema, migrations, row-level security | You are adding a table or touching the tenant boundary |
| [`deployment/`](deployment/) | Compose, Kubernetes, environment variables, secrets | You are deploying, or you need to know what a variable does |
| [`user-guides/`](user-guides/) | What the product does, from the user's side | You need to know how a feature is meant to behave |
| [`design/`](design/) | Design language, card charter, UI specs | You are building a surface |
| [`ux/`](ux/) | UX playbooks: visual evidence, file explorer, motion on the public site ([`ux/motion.md`](ux/motion.md)) | You are adding a user-visible component, or animating anything on the site |
| [`product/`](product/) | Every capability on one page ([`capabilities.md`](product/capabilities.md)); every question waiting on the product owner, and the answers ([`decisions/`](product/decisions/README.md)); vision, positioning, long-form writing, the public site's audiences and keyword map ([`website-conversion-and-seo.md`](product/website-conversion-and-seo.md), the SEO/GEO audit [`seo-geo-audit-2026-09.md`](product/seo-geo-audit-2026-09.md)) | You want the why behind the roadmap, or you are writing for the public website |
| [`roadmap/`](roadmap/) | Where this is going: the agentic workspace review, the artifact design of record, its product-perspective review, IFC, spatial reasoning, cross-project RAG; the continuous-improvement ledger ([`continuous-improvement-ledger.md`](roadmap/continuous-improvement-ledger.md)) is the loop's running state | You are scoping something that is not built yet |
| [`roadmap/README.md`](roadmap/README.md) | Status of every roadmap doc: live, dated review, revised or superseded, with one line each | You want to know whether a roadmap doc still describes what ARCHOS is building |
| [`observability/`](observability/) | **Langfuse is our observability platform and everything is observable in it** ([ADR-0089](adr/0089-langfuse-is-the-observability-platform-and-everything-is-observable.md)): the trace and score contract, the guide for analysts and the Fachbereich, the audit | You add a model call, a quality check or a surface, or you want to read how the product behaves |
| [`audit/`](audit/) | Dated, point-in-time audits and measurements (the file name carries the month), and frozen run logs from past audit and feedback-triage loops | You are tracing where a finding or a spec's evidence came from, or want what was measured at a date |
| [`compliance/`](compliance/) | Audits, external dependency review, and the [data-flow register](compliance/data-flow-register.md) (every place data leaves the cluster; the processor page and DPA annex are generated from it), and the [November 2026 vendor audit](compliance/vendor-audit-2026-11.md) (what is open before the AVV's vendor list can be signed) | You are answering a compliance question, or adding a vendor, host, key or base URL |

## Architecture

Start with [`system-overview.md`](architecture/system-overview.md), then
[`backend-deep-dive.md`](architecture/backend-deep-dive.md).

| Area | Documents |
|---|---|
| Where is what | [`where-is-what.md`](architecture/where-is-what.md) — concept to owning module, doc and ADR |
| Patterns | [`patterns-in-use.md`](architecture/patterns-in-use.md) |
| Whole system | [`system-overview.md`](architecture/system-overview.md), [`overview.md`](architecture/overview.md), [`backend-deep-dive.md`](architecture/backend-deep-dive.md), how a chat turn runs and its rules: [`chat-agent.md`](architecture/chat-agent.md) |
| BFF and data | [`bff-service-architecture.md`](architecture/bff-service-architecture.md), [`grid-app-database.md`](architecture/grid-app-database.md), [`multitenancy-and-auth-spec.md`](architecture/multitenancy-and-auth-spec.md), the UI and BFF rules in full: [`workspace-rules.md`](architecture/workspace-rules.md) |
| Documents and projects | [`document-roles.md`](architecture/document-roles.md), how a document keeps its Fassungen, from upload to answer: [`revisions.md`](architecture/revisions.md), marks on a document, the Prüfansicht, and what the agent did on them (wakes, the change record, undo): [`document-annotations.md`](architecture/document-annotations.md), a change the agent proposes and a person applies: [`proposed-changes.md`](architecture/proposed-changes.md), [`filesystem-design.md`](architecture/filesystem-design.md) (exploration, superseded in scope — read its header first), `2026-08-13-file-native-ownership-design.md` (removed; in git history at `56ee3329`), [`agent-authored-documents.md`](architecture/agent-authored-documents.md) (built, the design of record), [`user-guides/agent-authored-reports.md`](user-guides/agent-authored-reports.md) |
| Knowledge and retrieval | [`agent-document-provenance.md`](architecture/agent-document-provenance.md), [`rag-system-audit-2026-08.md`](audit/rag-system-audit-2026-08.md), [`ingestion-pipeline.md`](architecture/ingestion-pipeline.md) (how a document is read, drawn stage by stage, with where the time goes; where it goes next: [`ingestion-north-star.md`](roadmap/ingestion-north-star.md)), [`visual-ingestion.md`](architecture/visual-ingestion.md), [`visual-extraction-schema.md`](architecture/visual-extraction-schema.md), [`citation-system-audit-2026-07.md`](audit/citation-system-audit-2026-07.md), [`quote-verification-calibration-2026-07.md`](audit/quote-verification-calibration-2026-07.md). The proposed move to Qdrant, rebuilt from first principles (scope as a filter, office-wide cross-project search): [`qdrant-retrieval-design.md`](architecture/qdrant-retrieval-design.md); the gates measured on the OIB corpus: [`qdrant-gates-2026-10.md`](audit/qdrant-gates-2026-10.md). How the agent reads the office's documents through `ls`, `glob`, `grep` and `read_file` beside ranked search, and where the page text comes from: [`agent-filesystem.md`](architecture/agent-filesystem.md). Why there is no meta-vs-research split any more: [ADR-0052](adr/0052-one-answering-agent-no-intent-router.md) |
| Project mail | mail sent to a project waits until a person files it, and a conversation becomes one E-Mail-Verlauf: [`inbound-mail.md`](architecture/inbound-mail.md); the Outlook archive into the same Verläufe: [`mail-import.md`](architecture/mail-import.md); the decisions: [ADR-0137](adr/0137-mail-sent-to-a-project-waits-until-a-person-files-it.md), [ADR-0138](adr/0138-project-mail-arrives-through-cloudflare-email-routing-and-a-signed-worker.md) |
| Memory | [`project-memory-design.md`](architecture/project-memory-design.md), [`memory-system-audit-2026-07.md`](audit/memory-system-audit-2026-07.md), [`memory-reflection-audit.md`](architecture/memory-reflection-audit.md), [`post-answer-stages.md`](architecture/post-answer-stages.md) |
| Failure learning | [`platform-failure-learning.md`](architecture/platform-failure-learning.md), [`semantic-notes.md`](architecture/semantic-notes.md) |
| The agent's capabilities | the north star for the agent as the office's most experienced colleague, how far each capability is today and what closes the gap: [`agent-capabilities.md`](architecture/agent-capabilities.md); what the star sounds like, answer by answer, and the eval rows that check it: [`north-star-answers.md`](architecture/north-star-answers.md); the agent making real Word, Excel, PowerPoint and PDF files by running code, every part from tool to deploy: [`agent-code-execution.md`](design/agent-code-execution.md) |
| Agent surface | how an agent, Claude, Cursor or the built-in agent, reaches what only the built-in agent has (one MCP server, the operation catalog, connecting a client): [`agent-surface.md`](architecture/agent-surface.md), [`cards.md`](architecture/cards.md), how to add a tool or a data source: [`adding-a-tool.md`](architecture/adding-a-tool.md), how the workspace tools act (drafts, the signed envelope, proposals, other projects, BIM): [`workspace-tools.md`](architecture/workspace-tools.md), [`agent-skills.md`](architecture/agent-skills.md), [`llm-providers.md`](architecture/llm-providers.md), [`org-model-configuration.md`](architecture/org-model-configuration.md). What a turn's instructions may and may not do, and which constraint sits in which layer: [`hobble-register-2026-09.md`](architecture/hobble-register-2026-09.md), [ADR-0060](adr/0060-three-instruction-layers-and-tools-that-answer.md). Where a turn spends its LLM calls, and what takes them out — cards in the envelope, speculative retrieval, a decision model (Jev) where it adds and never withholds: [`turns-per-answer-audit-2026-09.md`](audit/turns-per-answer-audit-2026-09.md). Whether the verification repair should rewrite a whole answer the reader has already read: [`repair-pass-alternatives-2026-09.md`](audit/repair-pass-alternatives-2026-09.md). Whether the answering prompt defines a good answer, and what current guidance says: [`prompt-audit-2026-09.md`](audit/prompt-audit-2026-09.md). What a deep research report carries and the reader's lever over a run: [`deep-research-report.md`](architecture/deep-research-report.md). What a turn may draw on and who reads the chat, decided once in the BFF: [`conversation-context.md`](architecture/conversation-context.md) |
| Collaboration and lifecycle | [`collaboration-lifecycle.md`](architecture/collaboration-lifecycle.md), [`adding-a-shareable-resource-type.md`](architecture/adding-a-shareable-resource-type.md), [`deletion-pipeline.md`](architecture/deletion-pipeline.md) |
| Scale and cost | [`latency-and-caching-audit-2026-09.md`](audit/latency-and-caching-audit-2026-09.md), where a chat turn's seconds measurably go and what effort, search rounds and startup cost: [`turn-latency-measured-2026-09.md`](audit/turn-latency-measured-2026-09.md), [`scaling-review-2026-07.md`](audit/scaling-review-2026-07.md), [`scaling-review-2026-07-phase2.md`](audit/scaling-review-2026-07-phase2.md), [`rate-limiting-and-load-protection.md`](architecture/rate-limiting-and-load-protection.md), [`usage-budgets.md`](architecture/usage-budgets.md) |
| Reach | [`country-extensibility.md`](architecture/country-extensibility.md), [`backend-message-localization.md`](architecture/backend-message-localization.md) |
| Surfaces | [`design/design-language.md`](design/design-language.md), [`design/run-block.md`](design/run-block.md) (what a run looks like in the thread, and how its moves are ordered), [`design/streaming-chat-answer.md`](design/streaming-chat-answer.md) and every phase and edge of a turn with its fixture and check: [`design/lifecycles/chat-turn.md`](design/lifecycles/chat-turn.md), the chat wire being rebuilt on typed events: [`design/chat-wire-v2.md`](design/chat-wire-v2.md), the agent's `execute` tool, code in an isolate: what it enables and how it runs (built, off until a stack enables the runner): [`design/agent-code-execution.md`](design/agent-code-execution.md), which drawing an answer carries and when: [`design/answer-visuals.md`](design/answer-visuals.md), how rich an answer gets and the block dialect behind it: [`design/answer-richness.md`](design/answer-richness.md), how a diagram is read and drawn: [`architecture/diagrams.md`](architecture/diagrams.md), [`design/project-surfaces.md`](design/project-surfaces.md), [`design/answer-card-charter.md`](design/answer-card-charter.md), what a citation must do for an architect, the gaps and the slices that close them: [`design/citations.md`](design/citations.md) |

## Working practices

Index: [`contributing/README.md`](contributing/README.md).

| File | Description |
|---|---|
| [Working style](contributing/working-style.md) | The cases behind each working-style rule in `AGENTS.md` |
| [Definition of done](contributing/definition-of-done.md) | The evidence a change needs before anyone calls it done, and the closing checklist |
| [Testing and verification](contributing/testing-and-verification.md) | `task verify` as the merge gate, CI's sharding, the security stack, visual evidence |
| [Code conventions](contributing/code-conventions.md) | The `any` ban, coercing raw `sql<T>`, where shared helpers belong, capability doctrine |
| [Release notes](contributing/release-notes.md) | reno, what makes a note customer copy, publishing |
| [Gotchas](contributing/gotchas.md) | Known failures by symptom. Read before debugging a surprise |
| [Agent onboarding files](contributing/agent-onboarding-files.md) | What `AGENTS.md` and its `CLAUDE.md` bridge are for, and which rules belong where |
| [Agent skills](contributing/agent-skills.md) | When a procedure is a skill rather than a document, how `.claude/` is generated, which skills are installed |
| [Lifecycle matrix](contributing/lifecycle-matrix.md) | Every phase and edge of a very heavy surface with its fixture and check; instances in [`design/lifecycles/`](design/lifecycles/README.md) |
| [Correction ratchet](contributing/correction-ratchet.md) | Closing the layer that allowed an error |
| [Headless first](contributing/headless-first.md) | A capability is a route and an operation; how an agent reaches everything a person can do ([ADR-0122](adr/0122-everything-a-person-can-do-an-agent-can-do.md)) |
| [Documentation obligations](contributing/documentation.md) | Which doc to update for which change |
| [Lint evaluation](contributing/lint-evaluation.md) | Why the UI lints with oxlint, not ESLint or Biome, and what that cost |
| [Module seams](contributing/module-seams.md) | Which module may import which, checked by dependency-cruiser and import-linter |

## User guides

| File | Description |
|------|-------------|
| [Chat](user-guides/chat.md) | Chat interface, conversation workflows, data source toggles |
| [Projects](user-guides/projects.md) | Organizing documents and chats into projects with access control |
| [Documents](user-guides/documents.md) | Uploading, tracking, and downloading documents through the UI |
| [The download log](user-guides/download-log.md) | Who downloaded which document and who opened one in a folder with its own access list: what is recorded and why, 12 months at most, who sees it, and the works-council note for Austria and Germany |
| [Sensitive data, quarantine and folder access](user-guides/sensitive-data-and-access.md) | The office's sensitive-data list, the quarantine, the upload summary, the office's own roles, and restricting a folder to named people |
| [Sensitive data and the AI Act](user-guides/ai-act.md) | Which screening is rules and which decision is a model, where a person decides, what the audit log records, and how generated content is marked |
| [Reports the Agent Writes](user-guides/agent-authored-reports.md) | Where a deep-research report is filed, how it is marked as machine-written, why it stays out of the knowledge base, and who is responsible for it |
| [Connect your agent](user-guides/connect-your-agent.md) | Connecting your own AI assistant (Claude, ChatGPT, Cursor) to ARCHOS: setup per client, sign-in, what it can and cannot do, confirmations, revoking access, troubleshooting |
| [Knowledge Search](user-guides/knowledge-search.md) | How the AI searches OIB knowledge base and uploaded documents |
| [Keyboard Shortcuts](user-guides/keyboard-shortcuts.md) | The search window, `g …` section jumps, composer keys, and the two gates that enable them |
| [Documents](user-guides/documents.md) | Uploading, tracking, and downloading documents |
| [Knowledge Search](user-guides/knowledge-search.md) | How the assistant searches OIB knowledge and uploaded documents |
| [Keyboard Shortcuts](user-guides/keyboard-shortcuts.md) | The search window, `g …` section jumps, composer keys |

## Technical reference

| File | Description |
|------|-------------|
| [Architecture Overview](technical-reference/architecture-overview.md) | Two-tier architecture, component diagram, data flow |
| [Authentication Flow](technical-reference/authentication-flow.md) | WorkOS AuthKit sign-in, session resolution, JWT validation |
| [Chat Flow](technical-reference/chat-flow.md) | WebSocket chat, chat store, message streaming |
| [Collection Scoping](technical-reference/collection-scoping.md) | How a turn's collection scope is computed, signed and consumed |
| [Conversation Persistence](technical-reference/conversation-persistence.md) | Drizzle schema, CRUD routes, store hydration |
| [Document Ingestion](technical-reference/document-ingestion.md) | SeaweedFS upload, `/v1/ingest`, chunking, embedding, Qdrant |
| [OIB Sync](technical-reference/oib-sync.md) | Incremental OIB PDF ingestion with a SHA-256 hash registry |
| [WebSocket Gateway](technical-reference/websocket-gateway.md) | Gateway proxy, scope resolution, auth forwarding |
| [Answer-feedback export](technical-reference/answer-feedback-export.md) | The votes workbook and CSV: scope, sheets, every column and where it comes from |
| [BFF Proxy Pattern](technical-reference/bff-proxy-pattern.md) | Auth, scope injection, error handling, SSE passthrough |
| [Projects Access Control](technical-reference/projects-access-control.md) | WorkOS FGA project permissions |
| [UI Layout & Providers](technical-reference/ui-layout-providers.md) | App Router structure, providers, panel system, store |

## Deployment

| File | Description |
|------|-------------|
| [Environment Variables](deployment/environment-variables.md) | Every variable by category, with required-ness, defaults and owning service |
| [Docker Compose](deployment/docker-compose.md) | Service reference: images, ports, volumes, healthchecks, networks |
| [Kubernetes](deployment/kubernetes.md) | The Pulumi stack |
| [Project mail runbook](deployment/project-mail-runbook.md) | Taking project mail to production, top to bottom: the domain decision and today's DNS, Cloudflare plan, token, subaddressing and the RFC 2142 rules, the signing key in ESC, the three promotions, launch gates G0–G9 as a test protocol, pause, off and removal, "my mail didn't arrive", and what the customer sees |
| [Hatchet runbook](deployment/hatchet.md) | Where background work runs (ADR-0150): the `background-work` namespace and its cluster, enabling a stack, upgrades, the dashboard, what to watch, and the cutover from the claim queues |
| [Platform MCP gateway](deployment/platform-mcp-gateway.md) | How platform staff's agents reach the cluster's own MCP servers (Langfuse's) through agentgateway, signed in with WorkOS (ADR-0154): WorkOS setup, stack keys, connecting a client, first-deploy checks, adding a server |
| [Domain cutover](deployment/domain-cutover.md) | Moving every public host to the domain in `identity.json`: config values, 301s from the former domain, WorkOS/PostHog/Search Console, order and rollback (prepared, not done) |
| [Platform agent door runbook](deployment/platform-agent-door-runbook.md) | Switching on the operator console's MCP server for platform staff (ADR-0126), connecting a client in the GRID Platform organization, and what each refusal means |
| [Code runner runbook](deployment/code-runner-runbook.md) | Turning on the agent's `execute` tool and its browser: the GHCR packages, a stack's `codeRunnerEnabled` and `browserRendererEnabled`, the checks (`/health`, a test run), the known failures and their fix, and turning it off at once or for good |
| [Conversation context gate runbook](deployment/conversation-context-gate-runbook.md) | Whether slice 3b may deploy: the read-only gate script over active runs and queued jobs from before slice 2, and the `jobs.envelope_less_runs` metric after it |
| [Ingest memory runbook](deployment/ingest-memory-runbook.md) | Verifying the bounded raster decode in production: which build is running, the OOM signature, the `[ingest-mem]` lines, queue depth. Read-only throughout |
| [Qdrant runbook](deployment/qdrant-runbook.md) | Operating the vector store: metrics and alerts, restore from snapshots, peer replacement, rebuilds, upgrades, key rotation, the backend flip; every procedure with its drill |
| [Qdrant payload rename runbook](deployment/qdrant-payload-rename-runbook.md) | The English payload keys (`federal_state`, `clause_id`, `guideline`, `chunking: "clause"`), what still reads the German ones, and the rewrite that lets the fallback go |
| [CD](deployment/cd.md) | Continuous delivery |
| [Backfills](deployment/backfills.md) | Registering a stored-data rewrite the deploy runs on every deploy: the manifest, the two phases around the rollout, the owner credential, the log lines, and what CI runs twice |
| [Expand before switch](deployment/expand-and-switch.md) | Declaring an expand and the switch that needs it, and the CI and promotion checks that keep a switch off prod until prod runs its expand |
| [Rollback runbook](deployment/rollback.md) | Putting staging or production back on the build it ran before: when, the one command, what it cannot undo (the program, migrations, the data tier), and the follow-up |
| [Startup Flow](deployment/startup-flow.md) | Boot sequence: PostgreSQL init, SeaweedFS, uvicorn, gateway |
| [Security Config](deployment/security-config.md) | Auth configuration, storage credentials, key management |
| [WorkOS Provisioning](deployment/workos-provisioning.md) | Applying the authorization catalog |

## API reference

| File | Description |
|------|-------------|
| [BFF Routes](api/bff-routes.md) | Next.js API routes |
| [Collaboration Routes](api/collaboration-routes.md) | Sharing, inbox and mentions endpoints |
| [Python Endpoints](api/python-endpoints.md) | FastAPI backend endpoints |
| [WebSocket Protocol](api/websocket-protocol.md) | Message shapes over the socket |

## Database

| File | Description |
|------|-------------|
| [Schema](database/schema.md) | Tables and relationships |
| [Migrations](database/migrations.md) | How migrations run, and who runs them |
| [Row-Level Security](database/row-level-security.md) | The tenant boundary, and how to add a table to it |
