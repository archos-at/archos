# Architecture Decision Records

This directory holds the **Architecture Decision Records (ADRs)** for Piloti, the
workspace for architects and planning offices. An ADR captures a single
architecturally significant decision together with its context, the decision
itself, and its consequences, so the rationale survives team and template churn.

For what the product is, read [`VISION.md`](../../VISION.md). Accepted records 0006,
0025, 0037, 0052 and 0060 were written in the earlier frame of a building-regulation
assistant, and are read in the light of VISION.md.

New records use [MADR 4](https://adr.github.io/madr/). The shape is in
[`0000-template.md`](0000-template.md). Records 0001–0049 predate that template
and follow the lightweight
[Michael Nygard pattern](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions);
their bodies are left in the shape they were written in, because an accepted
decision is superseded rather than rewritten. Their status is metadata, not the
decision: since 2026-10 every record, old or new, carries it as frontmatter
`status:` and nowhere else, and `scripts/check_adrs.py` refuses any other form.

## Why ADRs

Piloti is a small team rapidly evolving a workspace for planning offices, built on
a third-party template (AI-Q). Decisions that are costly to reverse need a durable
rationale trail: new services, datastores, external dependencies, auth/tenancy/security models,
data-model changes, cross-cutting patterns, or anything that changes a public
contract. ADRs give us shared context and make onboarding easier.

## Process

```bash
python3 scripts/check_adrs.py --next    # the next free number, read from disk
cp docs/adr/0000-template.md docs/adr/NNNN-short-kebab-title.md
python3 scripts/check_adrs.py           # what `task lint:repo` runs
```

1. Take the number from `--next`. It reads the directory; this index lags it,
   and reading the index is how four numbers ended up used twice.
2. Open it as `proposed`. Fill in the frontmatter and the sections.
3. Add its row to the index below **in the same commit**.
4. When the team agrees, set `accepted` and update `date` in the same edit, in
   the file *and* in the index row.
5. When a later ADR replaces it, set `superseded by ADR-NNNN` here and name this
   one in the new record.

An accepted ADR is superseded, not rewritten; clarifications and typo fixes are
fine. Fill in **Confirmation** before accepting: the gate that keeps the decision
true, or an explicit statement that nothing enforces it yet.

One decision per record: "and we will also" is almost always a second ADR. A
rejected option names the premise it rests on, as a fact that can turn false (a
version, a measurement, a property of one tool), so a later reader re-checks the
premise rather than re-arguing the option. ADR-0046 and ADR-0127 each rejected an
option on a premise that later stopped holding
([the case](../contributing/working-style.md#a-rejection-names-its-premise)).

## Status legend

The frontmatter takes one of these and nothing else. Qualifications go in
Consequences, where a reader looks for them.

| Status | Meaning |
|--------|---------|
| `proposed` | Drafted and under discussion; not yet agreed. |
| `accepted` | Agreed and in effect. |
| `rejected` | Considered and declined; kept so it is not re-proposed. |
| `superseded by ADR-NNNN` | Replaced by a later decision; kept for history. |
| `superseded` | Replaced, and the replacing record is not written yet (0048). Becomes `superseded by ADR-NNNN` when it is. |
| `deprecated` | No longer relevant, but not directly replaced. |

## Index

| ADR | Title | Status |
|-----|-------|--------|
| [0001](0001-use-architecture-decision-records.md) | Use Architecture Decision Records | Accepted |
| [0002](0002-outsource-identity-to-workos.md) | Outsource identity to WorkOS | Accepted |
| [0003](0003-nextjs-bff-and-stateless-python-agent.md) | Next.js BFF + stateless Python agent | Accepted |
| [0004](0004-tenancy-ownership-and-access-model.md) | Tenancy, ownership & access model | Accepted |
| [0005](0005-object-storage-for-documents-minio.md) | Object storage for documents (MinIO) (store later migrated to SeaweedFS; see the ADR's Update section) | Accepted |
| [0006](0006-knowledge-collection-scoping.md) | Knowledge collection scoping | Accepted |
| [0007](0007-no-local-identity-sync.md) | No local identity sync | Accepted |
| [0008](0008-project-and-organization-memory.md) | Project & Organization Memory (single-writer) | Accepted |
| [0009](0009-websocket-only-chat-transport.md) | WebSocket-only chat transport | Accepted |
| [0010](0010-llm-agnostic-openai-compatible.md) | LLM-agnostic via OpenAI-compatible endpoints | Accepted |
| [0011](0011-deletion-pipeline.md) | Deletion pipeline (soft-delete → purge, legal holds) | Accepted |
| [0012](0012-cards-as-rich-ui-layer.md) | Cards as a general rich-UI presentation layer | Accepted |
| [0013](0013-base64url-context-headers.md) | base64url-encoded context headers | Superseded by ADR-0077 |
| [0014](0014-org-runtime-model-configuration.md) | Org-level runtime model configuration per agent group | Accepted |
| [0015](0015-llm-budgets-and-usage-ledger.md) | LLM spend limits and the auditable usage ledger | Accepted |
| [0016](0016-platform-tier-and-permission-registry.md) | Platform tier and the permission-driven authorization model | Accepted |
| [0017](0017-bff-repository-service-architecture.md) | BFF repository/service architecture | Accepted |
| [0018](0018-per-run-state-for-deep-research.md) | Per-run construction of deep research run state | Superseded by ADR-0202 |
| [0019](0019-write-through-usage-rollups.md) | Write-through daily rollups for budget enforcement | Accepted |
| [0020](0020-dragonfly-shared-cache.md) | Dragonfly as the shared cache tier | Accepted |
| [0021](0021-db-claimed-research-workers.md) | DB-claimed workers for deep-research execution (claim and reclaim partly superseded by 0150) | Superseded by ADR-0202 |
| [0022](0022-org-byok-llm-credentials.md) | Enterprise BYOK LLM credentials per organization (WorkOS Vault) and the org web-search setting | Accepted |
| [0023](0023-workflows-scheduled-research.md) | Workflows — saved research briefs with cron scheduling | Superseded by ADR-0202 |
| [0024](0024-org-wide-document-archiv.md) | Org-wide document Archiv | Proposed |
| [0025](0025-norm-registry.md) | Norm catalog — flat curated pointers + prose legal notes, admin-managed | Accepted |
| [0026](0026-unified-source-kind-model.md) | Unified source-kind model for citations, Herleitung, and reports | Accepted |
| [0027](0027-platform-workflow-templates.md) | Platform-managed workflow templates | Superseded by ADR-0046 |
| [0028](0028-horizontal-agent-scaling-conversation-affinity.md) | Horizontally scaling the aiq-agent container via conversation affinity | Accepted |
| [0029](0029-aspire-dashboard-telemetry.md) | Aspire standalone dashboard as the live telemetry pane | Superseded by ADR-0100 |
| [0030](0030-interactive-card-decisions-persist-on-the-message.md) | Interactive-card decisions persist on the message | Accepted |
| [0031](0031-err2issue-errors-to-github-issues.md) | err2issue — ERROR telemetry becomes deduplicated GitHub issues | Superseded by ADR-0100 |
| [0032](0032-shareable-resource-model.md) | The shareable-resource model, and where resource-level grants live | Accepted |
| [0033](0033-server-authoritative-shared-conversations.md) | Server-authoritative shared conversations (and the seam that keeps private ones local-first) | Accepted |
| [0034](0034-mention-handoff-persisted-state.md) | The mention hand-off is persisted conversation state, not the agent's in-memory HITL | Accepted |
| [0035](0035-notification-model-and-inbox.md) | The notification model — a generic item frame, a type registry, and the database as the record | Accepted |
| [0036](0036-when-the-agent-answers-in-a-shared-thread.md) | When the agent answers in a shared thread (engagement modes, not judgement) | Accepted |
| [0037](0037-answer-provenance-persists-on-the-message.md) | An answer's provenance — and its open questions — persist on the message | Accepted |
| [0038](0038-one-authorization-catalog-and-decision-point.md) | One authorization catalog, one decision point, and a coverage gate | Accepted |
| [0039](0039-live-shared-turns-and-composing-presence.md) | Live shared turns and composing presence | Accepted |
| [0040](0040-layered-rate-limiting-and-load-protection.md) | Layered rate limiting — the edge limits traffic, the app limits consumption | Accepted |
| [0041](0041-row-level-security-for-tenant-isolation.md) | Row-level security for tenant isolation | Accepted |
| [0042](0042-object-storage-durability-and-quota.md) | Object-storage durability — backup, quota, and least privilege | Proposed |
| [0043](0043-seaweedfs-split-topology-and-per-tenant-buckets.md) | SeaweedFS split topology, a Postgres filer store, and a bucket per tenant | Proposed |
| [0044](0044-langfuse-durable-llm-observability.md) | Langfuse as the durable LLM-observability backend | Accepted |
| [0045](0045-ifc-models-as-a-queryable-building-not-a-document.md) | IFC models are a queryable building, not another document | Accepted |
| [0046](0046-agent-skills.md) | Agent skills — user-selected, progressive-disclosure instruction packages | Proposed |
| [0047](0047-document-shelf-travels-as-data.md) | A document's shelf travels as data, not as a name or a label | Accepted |
| [0048](0048-tool-schemas-stay-with-the-provider.md) | Tool schemas stay with the provider, and a namespace is what makes that true | Superseded |
| [0049](0049-folders-travel-as-a-materialised-path.md) | Folders reach the backend as a materialised path, mirrored on move | Proposed |
| [0050](0050-scoped-agent-onboarding-guides.md) | Agent onboarding guides are scoped per service and bridged into Claude Code by import | Accepted |
| [0051](0051-tasks-are-the-durable-unit-of-delegated-work.md) | A task row is the durable unit of delegated work: pinned requester, lifecycle and review, filing at completion | Accepted |
| [0052](0052-one-answering-agent-no-intent-router.md) | One answering agent per turn, no intent router in front of it (the escalation in the envelope superseded by 0201) | Accepted |
| [0053](0053-credits-price-list-and-usd-cost.md) | Tenants see credits, the platform sees USD as charged, and a margin multiplier sits between them | Accepted |
| [0054](0054-document-versions-and-the-publish-door.md) | A document has versions, and only a person opens the publish door | Accepted |
| [0055](0055-api-first-workspace-primitives.md) | A workspace primitive is an HTTP route with a typed client, and every consumer is a client of it | Accepted |
| [0056](0056-unified-ingest-pipeline.md) | Unified document processing pipeline with concurrent VLM enrichment | Accepted |
| [0057](0057-agentic-retrieval-quality-package.md) | Agentic retrieval quality package (filters, hybrid RRF, LLM-judge reranker) | Accepted |
| [0058](0058-retrieval-correctness-and-the-measurement-gate.md) | Retrieval correctness, structure-aware chunking, and the measurement gate | Proposed |
| [0059](0059-assignment-is-not-access.md) | Assignment is not access (and not provenance) | Proposed |
| [0060](0060-three-instruction-layers-and-tools-that-answer.md) | Instructions live in three layers, and a tool delivers an answer | Accepted |
| [0061](0061-a-grounding-hit-is-a-record-and-the-text-is-its-rendering.md) | A grounding hit is a record, and the text a tool returns is its rendering | Proposed |
| [0062](0062-a-run-is-a-message-in-the-thread-that-commissioned-it.md) | A run is one message in the thread that commissioned it, and its ledger is what the reader sees | Proposed |
| [0063](0063-short-skill-bodies-ride-the-prompt.md) | A short skill body rides the prompt; the catalog line is for the long ones | Proposed |
| [0064](0064-a-decision-model-decides-and-never-withholds.md) | A decision model decides before the answer, and may only add to the turn | Proposed |
| [0065](0065-a2ui-renders-every-card.md) | A2UI renders every card, and an answer may compose them | Accepted |
| [0066](0066-the-answer-prose-streams-and-the-verified-frame-settles-it.md) | The answer's prose streams as it is written, and the verified frame settles it (the envelope superseded by 0201) | Accepted |
| [0067](0067-the-repair-corrects-a-misremembered-quote-in-place.md) | The repair corrects a misremembered quote in place, and nothing else | Accepted |
| [0068](0068-use-nemo-agent-toolkit-as-designed.md) | Use the NeMo Agent Toolkit as designed: NAT runs the workflow, LangGraph streams natively, and the chat wire is ours | Accepted |
| [0069](0069-the-answer-is-markdown-and-a-card-must-earn-its-place.md) | The answer is Markdown, drawn richly, and a card must carry what Markdown cannot | Accepted |
| [0070](0070-office-files-are-viewed-through-a-pdf-rendition.md) | Office files are viewed through a PDF rendition that Gotenberg makes | Accepted |
| [0071](0071-word-and-presentation-files-are-indexed-from-their-rendition.md) | Word and presentation files are indexed from their PDF rendition | Accepted |
| [0072](0072-the-knowledge-layer-has-one-backend-llamaindex.md) | The knowledge layer has one backend: llamaindex | Superseded by ADR-0115 |
| [0073](0073-a-coverage-gap-is-stated-never-enforced.md) | A coverage gap is stated in the block, never enforced on the pool | Accepted |
| [0074](0074-zero-data-retention-is-the-default-enforced-at-one-seam.md) | Zero data retention is the default, enforced at one OpenRouter seam | Accepted |
| [0076](0076-ingestion-is-claimed-fairly-from-a-durable-queue.md) | Ingestion is claimed fairly from a durable queue, by a tier that scales on its depth | Superseded by ADR-0150 |
| [0077](0077-prompt-context-is-loaded-over-http-not-websocket-headers.md) | Prompt context is loaded over HTTP, not carried in WebSocket headers | Accepted |
| [0078](0078-folders-are-a-property-of-a-shelf-not-of-a-project.md) | Folders are a property of a shelf, not of a project: the Archiv gains folders through the one folder implementation | Accepted |
| [0079](0079-background-work-runs-on-one-claim-substrate.md) | Background work runs on one claim substrate, in worker pools KEDA scales on their queues | Superseded by ADR-0150 |
| [0080](0080-chat-drops-affinity-for-the-conversation-bus.md) | Chat drops conversation affinity for the conversation bus, and the backend scales on turn occupancy | Proposed |
| [0081](0081-every-model-call-passes-one-priority-aware-provider-limiter.md) | Every model call passes one priority-aware provider limiter that adapts to 429s | Proposed |
| [0082](0082-backend-roles-are-split-by-job-and-named-after-it.md) | Backend roles are split by job, and named after it | Accepted |
| [0083](0083-postgres-connections-go-through-a-transaction-pooler.md) | Postgres connections go through a transaction pooler; session features take a direct connection | Proposed |
| [0084](0084-the-backend-authorizes-a-job-by-the-scope-the-bff-signed.md) | The backend authorizes a job by the scope the BFF signed | Proposed |
| [0085](0085-outlook-archives-are-read-by-range-and-filed-as-the-person-per-mail.md) | Outlook archives are read by range and filed as the person, one folder per mail | Accepted |
| [0086](0086-uploads-are-screened-locally-and-matches-wait-in-quarantine.md) | Uploads are screened locally before any model sees them, and matches wait in quarantine | Accepted |
| [0087](0087-folder-access-follows-workos-roles-and-a-restricted-folder-is-its-own-collection.md) | Folder access follows WorkOS roles, and a restricted folder is its own retrieval collection (partly superseded by 0088) | Accepted |
| [0088](0088-folder-access-is-read-write-per-role.md) | Folder access is read/write per role | Accepted |
| [0089](0089-langfuse-is-the-observability-platform-and-everything-is-observable.md) | Langfuse is the observability platform, and everything the product does is observable in it | Accepted |
| [0090](0090-a-closed-project-is-read-only-and-open-to-the-office.md) | A closed project is read-only and open to the whole office | Accepted |
| [0091](0091-the-steckbrief-keeps-people-apart-from-the-profile.md) | The Steckbrief keeps its people apart from the profile (its people list partly superseded by 0101) | Accepted |
| [0092](0092-ausmisten-proposes-from-metadata-and-bins-through-a-subfolder.md) | „Ausmisten" proposes from metadata, and bins through a subfolder of each document's folder | Accepted |
| [0093](0093-the-server-marks-the-message-that-drew-on-a-restricted-folder.md) | The server marks the message that drew on a restricted folder, and the mark outlives the chat | Accepted |
| [0094](0094-the-agent-searches-other-projects-as-the-conversations-audience.md) | The agent searches other projects as the conversation's audience, and a closed project restricts nobody | Accepted |
| [0095](0095-permitting-memory-is-derived-from-the-documents-at-ingest.md) | Permitting memory is derived from the documents at ingest, read by meaning | Proposed |
| [0096](0096-a-closed-project-s-experience-is-read-from-its-documents-as-suggestions.md) | A closed project's experience is read from its documents, as suggestions a person confirms | Proposed |
| [0097](0097-who-holds-a-folder-s-own-list-is-a-workos-folder-role.md) | Who holds a folder's own access list is a WorkOS folder role | Accepted |
| [0098](0098-the-project-lifecycle-is-a-small-state-machine.md) | The project lifecycle is a small state machine, and the Abschluss belongs to the closing | Accepted |
| [0099](0099-fassungen-across-file-names-are-a-confirmed-link-not-a-merge.md) | Fassungen across file names are a confirmed link, not a merge | Proposed |
| [0100](0100-posthog-is-the-product-platform-and-langfuse-feeds-it.md) | PostHog is the product platform, and Langfuse feeds it the LLM traces | Accepted |
| [0101](0101-the-steckbrief-lists-the-projects-members-on-its-own.md) | The Steckbrief lists the project's members on its own | Accepted |
| [0102](0102-file-workspaces-load-a-folder-level-by-pages.md) | File workspaces load a folder level by pages | Proposed |
| [0103](0103-bun-is-the-javascript-toolchain-node-the-runtime.md) | Bun is the JavaScript toolchain, Node the runtime | Accepted |
| [0104](0104-a-document-is-a-timeline-of-fassungen-and-approval-is-separate.md) | A document is a timeline of Fassungen, and approval is a separate round | Accepted |
| [0105](0105-piloti-works-on-shared-objects.md) | Piloti works on shared objects, as the person it acts for | Accepted |
| [0106](0106-events-on-pilotis-work-wake-a-turn.md) | Events on Piloti's work wake a turn, run as the person who acted | Accepted |
| [0107](0107-a-running-turn-is-steered-at-its-next-tool-step.md) | A running turn is steered at its next tool step | Accepted |
| [0108](0108-background-runs-act-as-the-person-who-commissioned-them.md) | Background runs act as the person who commissioned them | Accepted |
| [0109](0109-every-change-piloti-applies-knows-its-turn.md) | Every change Piloti applies knows its turn | Accepted |
| [0110](0110-live-channels-are-one-module-over-dragonfly.md) | Live channels are one module of our own over Dragonfly | Proposed |
| [0111](0111-piloti-sets-a-project-up-from-its-documents.md) | Piloti sets a project up from its documents, as an agent of its own writing suggestions onto the profile | Proposed |
| [0112](0112-web-push-for-the-inbox.md) | Web Push for the inbox: VAPID and `web-push`, a worker that caches nothing, minimal encrypted payloads, queued from the inbox write path | Proposed |
| [0113](0113-a-held-files-reason-is-a-typed-verdict-stored-as-data.md) | A held file's reason is a typed verdict, stored as data | Accepted |
| [0115](0115-qdrant-replaces-chroma-reached-through-qdrant-client.md) | Qdrant replaces Chroma as the vector store, reached through qdrant-client | Accepted |
| [0116](0116-retrieval-scope-is-a-payload-filter-compiled-in-one-place.md) | Retrieval scope is a payload filter compiled in one place, not a collection | Accepted |
| [0117](0117-a-document-is-parsed-on-one-worker-in-a-bounded-page-pipeline.md) | A document is parsed on one worker, in a bounded page pipeline | Proposed |
| [0118](0118-posthog-support-is-the-record-for-product-feedback.md) | PostHog Support is the record of triage for product feedback | Accepted |
| [0119](0119-every-metric-goes-to-posthog-through-the-collector.md) | Every metric goes to PostHog, through the collector, from an agent on every node | Accepted |
| [0120](0120-addresses-are-geocoded-by-a-self-hosted-photon.md) | Addresses are geocoded by a Photon in the cluster, over the Austrian OSM extract | Superseded by ADR-0151 |
| [0121](0121-bulk-work-is-owned-by-the-server.md) | Bulk work is owned by the server: a durable run on `bff_job_queue`, never a loop in the browser | Accepted |
| [0122](0122-everything-a-person-can-do-an-agent-can-do.md) | Everything a person can do, an agent can do: one MCP server, every agent a client | Accepted |
| [0123](0123-piloti-works-the-office-through-its-door.md) | Piloti works the office through its door: workspace state in every turn, a work report, and an eval that measures it | Accepted |
| [0124](0124-agents-consult-piloti-over-mcp-and-a2a.md) | Agents consult Piloti: an ask over MCP, and an A2A server on the same primitive | Accepted |
| [0125](0125-every-sentence-shows-where-it-comes-from.md) | Every sentence shows where it comes from: per-sentence provenance, confidence held to the weakest claim | Accepted |
| [0126](0126-the-operator-console-has-its-own-mcp-door.md) | The operator console has its own MCP door: a second server for platform staff, its own audience | Accepted |
| [0127](0127-search-finds-list-orients-read-reads.md) | Search finds, list orients, read reads: the office's files become navigable beside RAG, and a folder is a card | Proposed |
| [0128](0128-one-look-in-every-turn-shown-where-it-looked.md) | One look in every turn: Piloti looks at a region of a page in chat, canvas and door alike, and the reader sees where | Proposed |
| [0129](0129-piloti-learns-the-office-conventions.md) | Piloti learns the office's conventions: folder skeleton, where each Dokumentart is filed, Plannummer, Index and date patterns, counted from the office's projects and stated as "usually" | Accepted |
| [0130](0130-piloti-notices-a-new-fassung.md) | Piloti notices a new Fassung: it compares it unasked and leaves proposed marks where it changed | Superseded by ADR-0218 |
| [0131](0131-the-agent-api-speaks-one-dialect.md) | The agent API speaks one dialect: one word, one id slot, lean pages, views not rows | Accepted |
| [0132](0132-the-herleitung-shows-the-work-one-row-per-call.md) | The Herleitung shows the work: one row per call, grouped by round, with what it found | Proposed |
| [0133](0133-piloti-reads-the-estate-through-standard-filesystem-tools.md) | Piloti reads the office's documents through ls, glob, grep and read_file over its own backend, beside ranked search | Accepted |
| [0134](0134-extracted-page-text-is-stored-per-version.md) | Extracted page text is stored per version, and the index is derived from it | Proposed |
| [0135](0135-skills-run-on-deep-agents-skills-middleware.md) | Skills run on Deep Agents' SkillsMiddleware, in chat and in deep research | Proposed |
| [0136](0136-search-is-one-query-over-a-projection-beside-the-index.md) | Search is one query over a projection beside the index: the dossier's facts are filtered where authorization lives | Proposed |
| [0137](0137-mail-sent-to-a-project-waits-until-a-person-files-it.md) | Mail sent to a project waits until a person files it; a conversation is one document; its originals are evidence; a person may follow it | Accepted |
| [0138](0138-project-mail-arrives-through-cloudflare-email-routing-and-a-signed-worker.md) | Project mail arrives through Cloudflare Email Routing and a signed Worker; the BFF authenticates the sender | Accepted |
| [0139](0139-confidence-is-a-groundedness-check-of-the-answer.md) | Confidence is a groundedness check of the answer, graded by a model on everything the turn registered (grading narrowed by 0197) | Accepted |
| [0140](0140-a-turn-that-needs-the-person-pauses-and-a-new-run-resumes-it.md) | A turn that needs the person pauses, and a new run resumes it: LangGraph `interrupt()` with the checkpointer, as AG-UI 1.0's interrupt outcome | Proposed |
| [0141](0141-a-person-reworks-piloti-drawing-as-an-excalidraw-sketch.md) | A person reworks Piloti's drawing as an Excalidraw sketch; the model still writes mermaid | Accepted |
| [0142](0142-piloti-cards-render-in-the-persons-own-assistant-as-mcp-apps.md) | Piloti's cards render in the person's own assistant as MCP Apps, starting with the proposal card | Accepted |
| [0143](0143-a-computing-card-takes-reader-inputs-and-never-a-stated-result.md) | A computing card takes reader inputs, and never a stated result: named formulas recompute in the browser, cited limits stay fixed | Proposed |
| [0144](0144-piloti-moves-the-askers-viewer-through-allow-listed-frontend-tool-calls.md) | Piloti moves the asker's viewer through allow-listed frontend tool calls | Proposed |
| [0145](0145-the-repository-is-laid-out-by-job.md) | The repository is laid out by job: `apps/`, `packages/`, `contracts/`, `evals/`, moved one tree per PR, and no brand names (partly superseded by 0149) | Proposed |
| [0146](0146-piloti-draws-sketches-in-excalidraws-own-format.md) | Piloti draws sketches in Excalidraw's own format: an `excalidraw` fence, checked twice, drawn as it streams; amends 0141 | Proposed |
| [0147](0147-infrastructure-names-carry-no-brand.md) | Infrastructure names carry no brand: namespace `workspace`, Pulumi project `workspace`, moved by expand, switch and contract | Proposed |
| [0148](0148-a-list-is-worked-beside-the-real-surface-never-a-copy.md) | A list is worked beside the real surface, never a copy of it: one docked-panel primitive, and page overlays that leave it in view | Proposed |
| [0149](0149-the-product-name-is-copy-and-identifiers-carry-no-brand.md) | The product's name is copy and no identifier carries a brand: the product and its agent are ARCHOS (rule 4 amended by 0182) | Accepted |
| [0150](0150-background-work-runs-on-self-hosted-hatchet.md) | Background work runs on self-hosted Hatchet, with fairness keyed on the organization, in place of our claim queues; supersedes 0076 and 0079 | Accepted |
| [0151](0151-addresses-are-geocoded-by-komoots-public-photon.md) | Addresses are geocoded by komoot's public Photon instance, with no workload of ours; supersedes 0120 | Accepted |
| [0152](0152-dxf-drawings-are-viewed-through-a-pdf-the-backend-draws-to-scale.md) | DXF drawings are viewed through a PDF the backend draws to scale with ezdxf, with a text layer and a title block | Accepted |
| [0153](0153-a-dxf-drawing-is-a-site-the-agent-measures.md) | A DXF drawing is a site the agent measures: `dxf_measure` for parcels, setbacks and what remains buildable, and `dxf-measure` on the agent door | Accepted |
| [0154](0154-platform-staff-reach-in-cluster-mcp-servers-through-agentgateway.md) | Platform staff reach the cluster's MCP servers through one gateway: agentgateway behind Envoy, signed in with WorkOS | Accepted |
| [0155](0155-the-website-blog-is-edited-in-a-self-hosted-payload.md) | The website's blog is written in a self-hosted Payload and read on request; social posts are drafted there and published through Buffer | Proposed |
| [0156](0156-release-notes-have-three-tiers-and-the-public-page-shows-the-weekly-summary.md) | Release notes have three tiers: the public changelog shows the weekly summaries only, members read every note by week and area in the app, internal notes reach neither | Accepted |
| [0157](0157-attachments-from-outside-are-scanned-in-cluster-by-clamav.md) | Attachments from outside are scanned in the cluster by ClamAV before anyone can file or download them | Proposed |
| [0158](0158-a-projects-site-decides-its-law-the-offices-home-its-clock.md) | A project's site decides its law, and the office's home country only its own defaults; no project is placed by default | Accepted |
| [0159](0159-address-search-is-off-until-a-deployment-opts-in.md) | Address search is off until a deployment opts in; amends 0151 | Accepted |
| [0160](0160-an-operators-agent-reaches-platform-content-never-tenant-content.md) | An operator's agent reaches the platform's own content, never what offices wrote: tenant-content console operations are on no door, and the platform MCP gateway allowlists each server's tools | Proposed |
| [0161](0161-every-outbound-flow-is-a-row-in-one-data-flow-register.md) | Every outbound flow is a row in one data-flow register, and the legal page and DPA annex are generated from it | Proposed |
| [0162](0162-public-sources-are-configured-records-over-protocol-access-types.md) | Public sources are configured records over protocol access types and format engines, fetched from a sandbox | Proposed |
| [0163](0163-office-base-knowledge-shares-the-platform-records.md) | An office's own standards, commentaries and directives are base knowledge records with an owner, the same records the platform will hold | Proposed |
| [0164](0164-licensed-text-is-a-reference-outside-the-model-call.md) | Licensed text is a reference everywhere but inside the model call, and leaves it only as capped quotes | Proposed |
| [0165](0165-platform-knowledge-changes-through-reviewed-change-requests.md) | The platform's own base knowledge lives in the office layer's records and changes only through a reviewed change request | Proposed |
| [0166](0166-country-rules-are-rulesets-run-by-one-three-valued-evaluator.md) | Country rules are rulesets, decision tables in the base knowledge records, run by one three-valued evaluator | Proposed |
| [0167](0167-residency-is-decided-at-the-model-seam-per-cell.md) | Residency is decided at the model seam, per cell, and every generation records where it ran | Proposed |
| [0168](0168-which-edition-binds-is-a-route-through-relation-records.md) | Which edition binds where is a route through relation records, and Austria is the first pack | Proposed |
| [0169](0169-setup-facts-are-country-records.md) | Setup facts are country records: what a project's setup asks, derives and requests comes from its site's records | Proposed |
| [0170](0170-the-platform-door-is-agent-grade-for-onboarding-a-country.md) | The platform door is agent-grade for onboarding a country: captured citations, dry runs, idempotent writes, problem details and the person's yes | Proposed |
| [0171](0171-the-law-of-a-procedure-is-the-edition-its-reference-date-and-transitions-name.md) | The law of a procedure is the edition its node's reference-date rule and the amending editions' transitions name | Proposed |
| [0172](0172-a-site-address-resolves-against-official-registers-in-the-cell.md) | A site address resolves against official registers hosted in the cell, and stays unverified without a register hit; amends 0122, 0151 and 0159 | Proposed |
| [0173](0173-a-turn-learns-its-country-coverage-and-editions-from-one-knowledge-context.md) | A turn learns its country, coverage and editions from one knowledge context resolved in the BFF | Proposed |
| [0174](0174-public-sources-are-platform-records-kept-current-by-monitors.md) | Public sources are platform records, kept current by monitors that open change requests | Proposed |
| [0175](0175-the-cut-over-removes-the-austria-only-paths-and-their-switches.md) | The cut-over removes the Austria-only paths and their switches | Proposed |
| [0176](0176-a-platform-change-request-may-be-approved-alone-with-its-second-review-deferred.md) | A platform change request may be approved alone, with its second review deferred | Proposed |
| [0177](0177-what-the-project-and-the-office-set-goes-at-the-head-of-a-chat-request.md) | What the project and the office set goes at the head of a chat request, and history is edited in steps | Accepted |
| [0178](0178-an-edition-states-which-buildings-it-applies-to.md) | An edition states which buildings it applies to, and the chain runs that scope per building | Proposed |
| [0179](0179-lifecycles-are-declared-as-statechart-tables.md) | A record's lifecycle is declared once, as a statechart table | Proposed |
| [0180](0180-personal-memory-is-its-own-table-keyed-to-the-person.md) | A note has one home that says who reads it: personal memory is its own table, keyed to the person | Proposed |
| [0181](0181-a-reviewed-dev-release-may-be-carried-to-production-once-by-the-promotion.md) | A reviewed dev release may be carried to production once by the promotion | Accepted |
| [0182](0182-the-brand-is-swept-out-of-the-code-now.md) | The brand is swept out of the code now, not renamed on touch; the one agent is `agent/core/`; amends 0149 | Accepted |
| [0183](0183-a-drawing-scale-is-verified-only-by-a-persons-calibration.md) | A drawing's scale is verified only by a person's calibration, kept as what the person did | Proposed |
| [0184](0184-pull-request-ci-runs-on-runners-in-the-dev-cluster.md) | CI runs on runners in the dev cluster, with no Docker and no credentials | Proposed |
| [0185](0185-a-project-norm-goes-to-the-office-shelf-as-a-copy-and-leaves-a-reference.md) | A project norm goes to the office shelf as a copy, and the project keeps a reference | Proposed |
| [0186](0186-the-office-norms-add-on-as-a-bet.md) | The office-norms add-on as a bet | Proposed |
| [0187](0187-a-model-card-starts-its-3d-view-on-request.md) | A model card starts its 3D view on request | Accepted |
| [0188](0188-a-model-is-loaded-once-per-page-and-its-load-can-be-stopped.md) | A model is loaded once per page and its load can be stopped; geometry stays in the browser | Proposed |
| [0189](0189-a-model-view-is-one-description-and-an-isolated-set-is-part-of-it.md) | A model view is one description, and an isolated set is part of it | Proposed |
| [0190](0190-a-drawing-sheet-is-read-on-demand-in-one-frame.md) | A drawing sheet is read on demand, by one reader, into one frame | Proposed |
| [0191](0191-runs-are-listed-from-the-ledger-and-the-job-store-lists-nothing.md) | Runs are listed from the run ledger, and the backend's job store lists nothing | Proposed |
| [0192](0192-archos-design-governs-the-app-as-well-as-the-website.md) | ARCHOS Design governs the app as well as the website | Accepted |
| [0193](0193-a-person-s-own-shelf-is-drawn-on-only-where-its-owner-alone-reads.md) | A person's own shelf is drawn on only where its owner alone reads the chat | Proposed |
| [0194](0194-a-conversation-s-context-is-decided-once-in-the-bff-and-enforced-everywhere.md) | A conversation's context is decided once, in the BFF, and enforced everywhere | Proposed |
| [0195](0195-the-buerobibliothek-has-its-own-papierkorb-the-project-bin-over-a-shelf.md) | The Bürobibliothek has its own Papierkorb: the project bin's code over a shelf | Proposed |
| [0196](0196-one-chrome-stands-on-every-page-of-the-app.md) | One chrome stands on every page of the app | Accepted |
| [0197](0197-the-answer-check-judges-citations-and-statements-of-law-only.md) | The answer check judges citations and statements of law only; amends 0139 | Accepted |
| [0198](0198-a-person-may-release-a-draft-drawn-from-confidential-sources-after-checking-it.md) | A person may release a draft drawn from confidential sources after checking it | Accepted |
| [0199](0199-the-ingest-allowance-is-an-amount-per-budget-unit-set-per-office.md) | The ingest allowance is an amount per budget unit, set per office by the platform | Proposed |
| [0200](0200-a-document-is-its-id-and-its-name-is-unique-within-its-folder.md) | A document is its id, and its name is unique within its folder | Accepted |
| [0201](0201-chat-runs-on-one-deepagents-graph-per-conversation.md) | Chat runs on one deepagents graph per conversation | Accepted |
| [0202](0202-deep-research-is-retired-and-long-work-is-the-chat-agent-with-a-larger-budget.md) | Deep research is retired, and long work is the chat agent with a larger budget | Accepted |
| [0203](0203-a-skill-is-a-way-of-working-held-by-a-person-an-office-or-a-project.md) | A skill is a way of working, held by a person, an office or a project | Accepted |
| [0204](0204-what-the-chat-agent-is-told-is-placed-by-owner-and-by-how-often-it-changes.md) | What the chat agent is told is placed by its owner and by how often it changes | Accepted |
| [0205](0205-a-tool-declares-what-the-registries-know-about-it-beside-its-code.md) | A tool declares what the registries know about it, beside its code | Accepted |
| [0206](0206-every-skill-is-a-folder-in-the-database.md) | Every skill is a folder in the database, served whole and run in execute | Accepted |
| [0207](0207-the-agent-shows-html-views-in-a-sandboxed-frame.md) | The agent shows HTML views in a sandboxed frame | Proposed |
| [0208](0208-the-model-cites-a-passage-by-the-id-its-tool-result-printed.md) | The model cites a passage by the id its tool result printed | Accepted |
| [0209](0209-tsrs-type-checks-the-javascript-projects.md) | tsrs type checks the JavaScript projects, and oxlint's type-aware rules run on it | Accepted |
| [0210](0210-a-drawing-review-is-a-round-with-people-and-every-item-waits-on-one-of-them.md) | A drawing review is a round with people, and every item on the sheet waits on one of them | Accepted |
| [0211](0211-a-persons-ink-is-stored-not-hashed.md) | A person's ink is stored, not hashed | Accepted |
| [0212](0212-a-review-meeting-walks-a-sheet-set-and-its-minutes-are-a-snapshot.md) | A review meeting walks a sheet set, hides what is office only while outsiders are in the room, and its minutes are a snapshot | Accepted |
| [0213](0213-a-photo-on-an-annotation-belongs-to-its-message.md) | A photo on an annotation or a reply belongs to its message, and is seen by whoever sees the annotation | Accepted |
| [0214](0214-a-guest-comes-into-one-sheets-review-by-a-link-whose-token-is-stored-only-as-a-hash.md) | A guest comes into one sheet's review by a link whose token is stored only as a hash | Accepted |
| [0215](0215-a-revisions-unasked-differences-are-items.md) | A new revision's unasked differences are numbered items, found by geometry and kept per page | Superseded by ADR-0218 |
| [0216](0216-a-revision-keeps-its-title-block-and-an-older-upload-waits-for-a-yes.md) | A revision keeps its title block, and an older upload waits for a yes | Accepted |
| [0217](0217-callers-of-the-file-service-prove-their-office-by-a-token-the-bff-signs.md) | Callers of the file service prove their office by a token the BFF signs | Accepted |
| [0218](0218-a-document-opens-as-the-plan-with-nothing-beside-it-and-the-agent-adds-nothing-unasked.md) | A document opens as the plan with nothing beside it, and the agent adds nothing unasked | Accepted |
| [0219](0219-a-files-look-is-a-design-system-the-run-is-given.md) | A file's look is a design system the run is given, and the format skills carry none | Accepted |
| [0220](0220-files-are-set-in-the-brand-face.md) | Files the agent makes are set in the brand face, General Sans | Accepted |
| [0221](0221-the-agent-gets-every-capability-from-our-mcp-server.md) | The agent gets every workspace capability from our MCP server, and keeps only its own mechanics as native tools | Accepted |
| [0222](0222-review-is-a-round-and-a-stale-draft-waits-for-a-yes.md) | Review is a round beside the version, and a stale draft waits for a person's yes | Accepted |
| [0223](0223-every-route-method-is-one-variant-of-one-agent-operation.md) | Every route method is one variant of one agent operation | Accepted |
| [0224](0224-retire-the-doors-tools-mode.md) | Retire the door's tools mode; its instructions carry a generated list of what an agent can work on | Accepted |
| [0225](0225-our-agent-is-one-client-of-the-door.md) | Our agent is one client of the door: every call is answered by what it carries, never by which agent makes it | Accepted |
| [0226](0226-the-estate-is-read-at-the-door.md) | The office's documents are read at the door: `files-browse` lists, finds, greps and reads them for every agent | Accepted |
| [0227](0227-object-storage-grows-as-a-pool-never-a-disk-per-organization.md) | Object storage grows as a shared pool of volume servers, never as a disk per organization | Proposed |
| [0228](0228-an-issue-from-an-answer-stands-in-the-project-and-carries-a-copy-of-that-answer.md) | An issue handed over from an answer stands in the project, on no document, and carries a copy of that one answer | Proposed |

> Note: 0027, 0039, 0044 and 0047 were each independently used twice, every
> time because two people read the next number off this index instead of off
> the directory. The four later records were renumbered to 0056–0059 and
> `scripts/check_adrs.py` now fails on any repeat, so this table can no longer
> disagree with the directory about which record a number names. The renumbered
> four keep the pre-template shape they were written in — a number is metadata,
> a decision is not, so renumbering one does not rewrite it.
> Take the next number from `python3 scripts/check_adrs.py --next`, which reads
> the directory, not from this table.

### Numbers with no record

The index skips two numbers. None names a merged decision; each was drawn by
a branch that has not landed (checked 2026-11-03 against `develop` and the
pull requests that cite the number):

| Number | What happened to it |
|--------|---------------------|
| 0075 | Taken by the project mail inbox ADR on open PR #831 (and again on #1069). #833 moved its ingestion ADR from 0075 to 0076 to keep clear of it. Never merged. |
| 0114 | Held for a while by the Qdrant scope ADR on PR #1019, which moved to 0115 and 0116 when `develop` took 0113 first. Never merged. |

`--next` answers one past the highest number on disk, so it never hands
these out again. A branch that lands with one keeps it; a second branch holding
the same number fails `check_adrs.py` once the first has merged, and moves.

## Related documents

- System overview (source of truth): [`../architecture/system-overview.md`](../architecture/system-overview.md)
- Backend deep-dive: [`../architecture/backend-deep-dive.md`](../architecture/backend-deep-dive.md)
- Multi-tenancy & auth: [`../architecture/multitenancy-and-auth-spec.md`](../architecture/multitenancy-and-auth-spec.md)
