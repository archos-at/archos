# The Langfuse contract

**Langfuse is the app's observability platform** ([ADR-0089](../adr/0089-langfuse-is-the-observability-platform-and-everything-is-observable.md)).
Everything the product does with a model, every agent step and every quality
check lands there, and we improve the product from what it shows. This page is
the contract: what every trace carries, which scores exist, what Langfuse
itself is configured with, and what a change must do to keep all of it true.

We are actively working on this. If you find something the product does that
Langfuse does not show, it is a bug. Fix it or file it, and add it to the open
list in [`langfuse-audit-2026-10.md`](langfuse-audit-2026-10.md).

For the people reading the data rather than producing it (business analysts,
the Fachbereich): [`analyst-guide.md`](analyst-guide.md).

## What every trace carries

| Field in Langfuse | Where it comes from | Values |
|---|---|---|
| Trace name | `trace_context.trace_name_for_root` (agent runs), `observed_generation` (auxiliary calls) | `chat-turn`, `research-job`, `conversation-title`, `dictation` (one dictation request: a span with `transcribe_ms`, `polish_ms`, `polish_requested`, `polished`, `words`, `model`, `error`, the write-ups inside it), `dictation-polish` (the fast model, or the Small model beside it, writing a dictated transcript up as a message; input is the transcript, so no audio), `project-summary`, `consistency-check`, `skill-review`, `lesson-distill`, `feedback-digest`, `cleanup-proposal`, `change-summary`, `revision-compare` (one revision compare request whose regions the decision model triaged: a span holding its `decide.revision:triage` generations, metadata `page`; none when no decision ran), `revision-recheck` (one recheck of a Fassung's open marks: its `decide.revision:recheck` and `decide.revision:place` generations, metadata `marks`), `site-photo-check` (one site photo checked against open marks: its `decide.photo:which` and `decide.photo:verdict` generations, metadata `marks`; the photo never reaches the trace), `drawing-tape` (one tape call from the BFF: the `decide.sheet:reading` generation when it read the page for its rooms, the first time a page of a document version is detected, a `decide.rooms:referee` generation when its walls and its line weights outlined a room differently, one `decide.count:means` when a count was asked in words, the `decide.count:sort` batch that sorted the sheet's groups of alike symbols into its kinds, the `decide.count:alike` batch that held its unsure groups to a sure group of the same kind, and `decide.count:sample` for the counted places it asked about the legend; the `look-reading` trace beside it lists the sheet's kinds, once per sheet), `decision` (a decision-model call that ran in no chat turn and under no surface or ingest trace: one root generation `decide.<slot>`, observation metadata `slot`), `revision-visual-compare` (two page images in one vision call, input shown without the pixels; metadata `page`, `prompt_version` and `purpose`, `person` from the compare view or `notice` when the agent compared a new Fassung on its own, ADR-0130), `look-reading` (the second reader of `look` with a `question`: the office's ingest vision model on the same crop, input shown without the pixels, metadata `prompt_version` and `region`; an ERROR generation when the model could not be reached, and the tool still answers), `filing-fit` (where an upload batch belongs, or a root sort's chunk with `purpose: sort`; metadata `batch_id`, `project_id`, `shelf`, `basis`, and the counts; a decision on the proposal it made is a `piloti-decision` score on its trace, through `proposed_changes.origin_trace_id`. With `basis: mail` it places a held mail's attachments, and its text when the mail matched no E-Mail-Verlauf, from masked names, the masked subject and the sender's domain only (ADR-0137), under its own system prompt (`MAIL_SYSTEM_PROMPT`): metadata `surface: inbound_mail`, `text_placed`, `sender_class`, and the mail's id as `batch_id` and `mail_id`, in the session named by the mail's id, so every call for one mail (a retry included) and its `mail-thread-match` trace are found together; the BFF adds an `inbound-mail-suggestion` event to the trace with the run's outcome (`status`, `reason`, `asked`, `stored`, `will_retry`; level ERROR for a failure, `lib/langfuse/mail-suggestion-trace.ts`); a person's decision on each suggested part is a `piloti-decision` with subject `inbound_mail_suggestion`, through `inbound_mail_parts.suggestion_trace_id`. A `verified_writer`'s suggestion is filed by its sender's own filing without a click (ADR-0137's amendment), so no decision score follows it: read the acceptance rate on the other classes), `mail-thread-match` (a person's decision on the E-Mail-Verlauf a held mail matched: no generation, the trace exists to carry the score of the same name, ids derived from the mail's text part, in the mail's session; metadata `mail_id`, `project_id`, `part_id`, `strength`, `preselected`, `candidates`, `chosen_rank`, `sender_trust`, `via`), `folder-proposals.map` and `folder-proposals.reduce` (a root sort's new folders: the groups of one chunk, then the merge across them), `folder-card` (one folder's written card in the ingest worker, ADR-0127: the summary model, metadata `collection`, `depth`, `prompt_version`, `documents`, `subfolders`, `mode` (`incremental`: the old card and the diff alone; `full`: the whole folder), `max_output_tokens` and the diff sizes `diff_added`, `diff_removed`, `diff_changed`; a reply cut off at the output cap is its own generation with `finish_reason` `length`, followed by one more with twice the cap; a card that only lost documents is pruned without a call and has no generation), `similar-passages` (a retriever, not a generation: `observed_retrieval`), `agent-tool-call` (one MCP tool call on the agent door, or one A2A method, `apps/workspace/bff/langfuse/tool-call-trace.ts`: one `TOOL` observation `mcp.<operation>` or `a2a.<operation>`, and under it the backend's `tool.<tool>` span for a backend read; metadata and tags below), `backend-tool-call` (a backend read on `/v1/internal/tools/<tool>` that came without the door's `traceparent`: one span `tool.<tool>`), `source-monitor` (one run of the public-source monitor, `lib/langfuse/source-monitor-trace.ts`, ADR-0174: no generation, no page; metadata `checked`, `changed`, `failed`, `opened`, `duration_ms`, tag `feature:source-monitor`, and a `freshness-lag-days` score per watched source) |
| Environment | `APP_ENV`, coerced to Langfuse's alphabet | `production`, … Staging runs `APP_ENV=production` too, so the environment never names the deployment: the tag below does |
| Release | `GIT_SHA`, the image's commit | the commit hash |
| Deployment tags | `trace_context.deployment_tags` from `POSTHOG_DEPLOYMENT` (the Pulumi stack) and `POSTHOG_APP_HOST` (the app domain), which Pulumi sets on the Python tiers only where the PostHog switch is on, on every span: the agent runtime's (`TraceContextProcessor`), and every span `direct_trace`'s provider starts (`ProcessContextSpanProcessor`), Hatchet's step runs included. The BFF's traces (`agent-tool-call`, `source-monitor`, `mail-thread-match`) take them from `deploymentTags` in `bff/langfuse/tool-call-trace.ts`: its own `POSTHOG_DEPLOYMENT` and the redirect URI's host | `deployment:prod`, `deployment:dev`, and beside it `app_host:app.archos.tech`, `app_host:app.dev.archos.tech`; each absent when its value is unknown. `app_host:` from the deploy after 2026-11-17, `deployment:` from the deploy that adds it |
| Session | the conversation id (the runtime sets `session.id`); for a held mail's `filing-fit` and `mail-thread-match` traces, the mail's id | one session per chat, one per held mail |
| User | the verified WorkOS subject, only with `TRACE_IDENTITY_ATTRIBUTES=true` | WorkOS user id |
| Observation type | `nat.span.kind` mapped by `trace_context.observation_type` | `agent` (the turn), `generation` (a model call), `tool`, `retriever` (`retrieve.*`), `chain`, `embedding`, `guardrail`, `evaluator` |
| Prompt | `PromptLinkProcessor`, generations only | `chat-system-static-deep` and its version |
| Usage and cost | `UsageAttributeProcessor` (agent runtime), `observed_generation` (auxiliary) | usage details `input` (uncached), `input_cache_read`, `input_cache_creation`, `output`, `output_reasoning_tokens`, `total`; cost details `total`, the provider's billed cost, when it reports one; metadata `provider_generation_id`, OpenRouter's `gen-…` id (see [Usage on a generation](#usage-on-a-generation)) |

**A trace never holds image bytes.** A page crop reaches the chat model as a `data:image/...;base64,...`
block, and from there it is copied into the tool span's `output.value` and the next generation's
`input.value`. `InlineImageRedactionProcessor` (installed first, always, whatever the redaction policy) rewrites
every such URL in every string attribute of every span to `[image, N chars, sha256:<8>]`; auxiliary calls
go through the same helper, `common/image_redaction.redact_inline_images`. A trace says that an image was
sent, how large and which one, never the customer's drawing.

### Usage on a generation

A generation's numbers are the provider's own, from the `usage` object of its
reply: cached reads, cache writes and the billed `cost`, so a turn's cache hit
rate reads per call. The runtime's span exporter forwards only
`llm.token_count.prompt/completion/total` and dumps the reply as a message
whose `usage_metadata` is dropped, so the usage has to arrive in
`response_metadata`, the part of `chat_responses` that survives. Every path
puts the provider-shaped object there as `token_usage` and the provider's id
as `id`: a chat-completions reply does so itself (langchain merges its
`llm_output`), a streamed one through `provider_usage.install_chat_stream_cost_carrier`
(from the final chunk, which carries the usage), a Responses reply through
`cost_tracking.install_responses_cost_carrier`.
`UsageAttributeProcessor` reads it from `chat_responses` only and falls back to
the bare `llm.token_count.*`, which have no cache bucket and no cost.

The detail keys are the ones Langfuse's model definitions price:
`input_cache_read` and `input_cache_creation`. In the dev project's managed
definitions (2026-11-30) `input_cache_read` is priced wherever its alias
`input_cached_tokens` is, and `input_cache_creation` on many more than the alias
`input_cache_write_tokens`, which only the newest OpenAI ones carry. `input` is the uncached rest, so the buckets add
up to the prompt. With a `cost_details.total` Langfuse shows the billed cost
instead of pricing the tokens itself. The same `gen-…` id is the ledger's
`generationId` (`cost_tracking.extract_usage_event`), so a generation, its
usage row and `GET /api/v1/generation?id=` on OpenRouter name the same call.
`test_generation_cache_usage.py` runs a streamed, a non-streamed and a Responses
call through the runtime's LLM_END callback into these attributes.

### A chat turn's root observation

The root (`chat-turn`, type `agent`) is the turn as the reader got it: the
question as input, **the answer text as output**, and the outcome
(`observability/turn_outcome.py`). A failed turn's root is level `ERROR` with
the wire's error code; a turn the asker stopped is `WARNING`.

Trace metadata on the root:

| Key | Meaning |
|---|---|
| `turn_outcome` | `answered`, `refused`, `handed_off`, `cancelled`, `error` |
| `answer_route` | `meta`, `shallow`, `deep`, `error` |
| `answer_confidence`, `answer_confidence_capped` | what the reader saw, and which guard lowered it |
| `answer_sources`, `answer_cards`, `answer_card_types`, `answer_chars` | what the answer contained |
| `citations_removed`, `quotes_verbatim`, `quotes_not_found` | verification outcome, as counts |
| `citation_form`, `citation_ids_unknown` | how the answer cited (`passage_id` or `written_list`) and the passage ids it wrote that no passage carries (`core/answer_pipeline._emit_answer_scores`) |
| `research_truncated`, `handed_off_to_run`, `skills_activated`, `reasoning_effort` | how the turn ran |
| `error_code` | on a failed turn |
| `usage_llm_calls`, `usage_prompt_tokens`, `usage_completion_tokens`, `usage_total_tokens`, `usage_cost_usd`, `usage_cost_source`, `usage_error` | the turn's whole spend (`usage_rollup`) |
| `answer_dialect` | block census and repairs by kind |
| `answer_markdown_unparsed` | on a deep-harness turn whose Markdown answer the settle kept partly as written (`core/deep/middleware/settle.py`): `verdict` for a verdict line with no subject (no `topic`), `card` for a card fence that is not a JSON object. Any value is a model writing the answer form wrong |
| `answer_check_elapsed_ms`, `answer_check_evidence_chars`, `answer_check_answer_chars`, `answer_check_finish_reason`, `answer_check_output_tokens` | the answer check's call (`common/claim_judge.py`, ADR-0139), on every turn it ran in series (`confidence_check_in_series`; a check in the post-answer `confidence` stage runs after the turn's trace metadata is written, so these are not on its trace, an open gap; its scores are, by the trace id handed over with the snapshot): how long it took against `JUDGE_TIMEOUT_S`, the characters of the evidence block and of the answer it read, and how the reply ended. The call is a generation of the same trace, but the agent runtime's LangChain handler carries no caller metadata onto a generation span, and a call cancelled at the timeout may leave no ended generation, so its facts live here |
| `answer_check_unavailable`, `answer_check_truncated` | on a turn whose check gave no level: why (`no_judge`, `timeout`, `error`, `unparseable`, `no_reply`), and `true` when the reply stopped at the output budget. The same reason is the `confidence-judge-unavailable-reason` score and the stored `confidenceCheck.unavailableReason` |
| `answer_kind`, `work_done`, `work_proposed`, `work_blocked`, `work_next` | the answer's `kind` (`work` is an operations turn, ADR-0123), and on a work turn how many lines each section of its report holds |
| `lessons_arm`, `lesson_ids` | the platform-lessons experiment (`turn/context.py`): `treated`, `holdout` or `off`, and the comma-joined ids of the lessons in the digest the turn carried (none on a holdout turn). The holdout is a breakdown on these, not a join to the vote table. Always recorded: neither names a person |
| `ifc_op`, `ifc_outcome`, `ifc_model`, … | what a building-model tool did (`tools/bim/trace.py`) |
| `answer_precedent_sources`, `answer_precedent_projects` | cited sources from another project (ADR-0094), and from how many projects: the office's experience reaching the answer |
| `context_window`, `compact_at_tokens`, `compact_keep_tokens` | on every deep-harness turn (`core/deep/harness.py`): the turn model's context window from the OpenRouter catalog (absent when the catalog does not know the model), the reported prompt tokens at which the history compacts (half the window, or 200k when it is unknown) and the tokens of messages a compaction keeps (`core/deep/summarization.compaction_limits`) |
| `skills_offered` | the turn's skills (ADR-0135): how many the catalog listed (`core/deep/harness.py`). `skills_activated` above is what reached the model: a `read_file` of a `SKILL.md`, or a pinned body the envelope named |
| `building_law_uses` | how many editions the turn's knowledge context gave a role (ADR-0168, ADR-0175), on every turn; the site's chain is `jurisdiction_chains` below. `0` when the gate carries no uses |
| `law_sources` / `law_sources_dropped` | the released source records a law lookup may read this turn, as `key@revision`, and the keys of those the BFF could not carry (a configuration over 64,000 characters, or past eight); a lookup in a country whose source was dropped says so. Empty when the turn reads no country's law |
| `gate`, `coverage`, `jurisdiction_chains`, `pack_seqs`, `reference_dates`, `base_updated_since_last_answer` | the turn's knowledge context (ADR-0173, ADR-0175, `common/knowledge_context.py`), recorded on every turn: the gate (`organization_unplaced`, `site_unknown`, `not_entitled`, `knowledge_unavailable`, or a coverage `none` to `full`), the coverage at the site's leaf, each leaf's chain (`DE-NW:DE-NW>DE>EU`), the packs read with their stable release sequence (`DE:12,EU:3`), each procedure's reference day per node (`p1@AT-9=2023-06-01` for a filing day that has come, else `p1@AT-9=undetermined`), and the packs released since the conversation's last recorded answer (E42). Filter on `gate` to see how often a turn was refused or ran uncurated (a turn the BFF sent no context reads `knowledge_unavailable`; `site_country` and `site_confirmed` went with the text-read site, ADR-0175), and on `pack_seqs` to find the turns a rollback touched |
| `organization_id`, `project_id` | the tenant, only with identity attributes on |
| `$posthog_session_id` | the asker's PostHog browser session, only with identity attributes on and a UUIDv7 ([PostHog export](#posthog-export)) |
| `turn_surface` | where the question was asked: `chat`, `document_question` (a place drawn on a document, `user_message.focus_region`, or an element picked in a model, `user_message.focus_element`, or a passage selected in a text, `user_message.focus_passage`) or `annotation_thread` (asked in an Anmerkung's thread, `reply_in_thread` with the mark's id). Recorded by the socket for every turn (`record_turn_surface`); both document values also carry the tag `surface:document-workspace`. Before 2026-12-10 a place drawn on a document recorded `review_canvas` and a thread question `annotation_thread`, both with the tag `surface:review-canvas` |
| `turn_trigger`, `trigger_event_id` | on a turn an event woke, not typed (`user_message.trigger`, the BFF's wake job; ADR-0106): the kind (`thread_mention`, `thread_reply`, `assigned`) and the id of the reply or assignment that woke it. Recorded by the socket (`record_turn_trigger`) with the tag `trigger:<kind>`; absent on a typed turn The trace id's turn is `wakeTurnId(<event id>)`, the same id as the `agent_wakes` row and the job. A wake that started no turn (a cap, the switch, rights lost, a spent budget) has no model call and so no trace: it is on its `agent_wakes` row and in the WorkOS audit trail, as `piloti.wake.suppressed` when it was held (`lib/annotations/wake.ts`), as `piloti.wake.ended` when the job was refused or gave up (`lib/annotations/wake-audit.ts`) |
| `question_language`, `question_language_confidence`, `answer_language_instructed` | the language py3langid calls the person's newest message (ISO 639-1, or `undetermined` for one too short to call), its probability, and whether the turn context ended with the line telling the model to answer in it: only for a confident call that is not German (`common/question_language.py`, recorded by `agent.run`). A turn answered in German with `answer_language_instructed: true` is the model ignoring the line. |
| `steer_count` | on a turn the asker steered: how many of their notes (`steer`, typed while the turn ran) it has read so far, recorded by the agent node each time it reads one (`turn_steering._announce_steer`). With the tag `steered` |
| `thread_reply` | on a turn asked to answer in an Anmerkung's thread (`reply_in_thread`): `replied` (the model called `annotation-reply-create` through `call_operation` on that mark), `skipped` (it did not, so the socket posts the answer in the thread after the turn, `agent.turn.annotation_reply`), or `skipped_withheld` (it did not, and the conversation drew on a restricted folder, so nothing is posted). Recorded when the turn leaves the canvas (`settle_thread_reply`). The fallback's own post runs after the trace closes and is not an observation; this value is what keeps a model that stops replying in threads visible |
| `answer_excerpt_chars` | on a turn asked about a selected part of an earlier answer (`user_message.answer_excerpt`): the length of that part, recorded by `conversation_register._finished`. Absent on every other turn |
| `focus_region_viewed` | on a turn with a box only: whether a region view (`look` with `region`) ran, read off the turn's image budget (`conversation_register._finished`). `false` is a turn that answered about a drawing it never looked at |

Tags, the trace list's fast filter: `outcome:<…>`, `route:<…>`,
`confidence:<…>`, `capped:<…>`, `citations-removed`, `quote-not-found`,
`research-truncated`, `handed-off`, `error:<code>`, `feature:ifc`,
`feature:cross-project` (a `cross-project-*` lookup ran), `feature:canvas` (a canvas
tool ran), `feature:execute` (a script ran in the code runner), `surface:document-workspace` (the question was asked about a place on a
document or in one of its Anmerkungen's threads; `surface:review-canvas` before 2026-12-10), `steered` (the asker typed a note the
turn read mid-run), `trigger:<kind>` (an event woke the turn),
`kind:work` (an operations turn's work report),
`cited-precedent`,
`feature:<auxiliary feature>`, `surface:auxiliary`, and `org:<id>` with
identity attributes on. Tags are labels, never ids or text, with the one
exception of the tenant tag.

Each `cross-project-*` lookup the agent makes (ADR-0094; the pinned tools
`cross_project_search` and `cross_project_brief`, rendered by `tools/cross_project/presenter.py`) is also
a `retrieve.project_lookup` retriever observation, as `knowledge_search` is:
its input the action (`search`, `find`, `brief`) and the body sent (`scope`,
`query`, `offset`, `openFoldersOnly`), or `refused` with the door's code, its output what came
back as data, never passage text: `projects_in_scope`, `projects_searched`,
`next_offset`, the counts of passages, decisions and permit records, each
project named by id and status, and the picked passages by project, file, page
and score, with each pick's `solved` and the pool's `solved_any` and
`injection_flagged` when the hit judge ran (ADR-0064 use 11; `judged: false`
when it did not). A refusal is `{"refused": <code>}`: `not_found`, `audience_changed`, or the
door's problem code (`VALIDATION_FAILED` and the like). A run with no envelope
or a door it cannot reach is the `workspace.call` step's, as for every pinned
operation.

Each „Im Büro behandelt“ search (`POST /v1/collections/similar`) is a root
trace `similar-passages` holding one `retrieve.similar_passages` retriever
observation (`direct_trace.observed_retrieval`, since the route runs outside
agent runtime): its input the source's collection, file, page and kind, whether it named
a chunk, the length of its text and how many collections were searched; its
output `origin` (`point` or `embedded`), the filter fields (never values) and
the picks by collection, file, chunk, page and score. Metadata: `origin`,
`documents`, `candidates`. No passage text either way.

Each workspace search with text (ADR-0136, `POST /api/search`) asks the
backend's content search (`POST /v1/collections/search` with `purpose:
"workspace_search"`), and that call is a root trace `workspace-search` holding
one `retrieve.workspace_search` retriever observation (`observed_retrieval`,
as above): its input the query's length in `text_chars` and `text_tokens`
(never the words), how many `collections` were named, `groups` and
`files_per_group`, the `prefilter` mode (`document_ids`: the BFF's SQL
candidates named by id; `payload`: too many to name, so what they are and cite;
`none`), how many `document_ids` and which `filter_fields`; its output
`candidates` (the passages ranked), `documents` handed back, `with_document_id`,
`collections_with_hits`, `hits_per_collection` (the 50 collections with most,
by name: `proj_<uuid>`, `office_shelf_<org>`) and `below_meaning_floor` (the
documents dropped because they matched by meaning alone below the floor).
Metadata: `prefilter`, `collections`, `candidates`, `documents`,
`below_meaning_floor`. A grouped search without the purpose
(the cross-project lookup) is traced where the agent's presenter renders it, as
`retrieve.project_lookup`, never twice. The browser's side of the same search
is PostHog's `search_issued`, and the route's `Server-Timing` header splits its
time into `sql` and `content` ([`posthog-events.md`](posthog-events.md)).

Each canvas tool (the `canvas` function group, `tools/canvas/`) is a tool
observation of its own (`presence`, `annotation_list`, the pinned
`annotation_create`, and `call_operation` with `annotation-update`, `annotation-delete`
or `annotation-reply-create`, whose presenter writes `canvas.mark`, `canvas.update`, `canvas.delete`, `canvas.reply`
beside the `workspace.call` step), and under it a `canvas.<tool>` step
(`calls.observe`): its input the page, whether a region was asked, how many
marks landed, which fields an `update` changes; its
output counts and numbers, never the text of a mark, a reply, a note or a
label, nor a person's name: the document id, and `annotations`, `live` and
`by_kind` for `marks`, `proposed`, `created` and `pages` for `mark`, the
mark's `number`, the changed `fields`, its `status` and whether the note was
posted (`noted`) for `update`, `number` and `deleted` for `delete`, the mark's
`number` and its `replies` for `reply`, `peers`,
`drafts` and `selected` for `room`, `viewed` for `look` (whose input also says
whether it looked at a `draft`; an Office draft's PDF is a `workspace.call` step
beside it), `ok` for a gesture. A
refusal is `{"refused": <code>}`: `no_envelope`, `unresolved_document`,
`no_document_subject`, `forbidden`, `not_found`, `conflict`, `invalid`,
`assignee_unclear`, `unreachable`, `invalid_arguments`, or `restricted` (a write everyone who opens
the document would see, refused because the conversation drew on a restricted
folder or another project: `tools/canvas/policy.py`). The harness's one call,
taking the agent's cursor off a document when the turn ends, is a `canvas.leave`
step.

Each `execute` run (a script in the code runner, `tools/execute/`) is a
`execute.run` step under the tool's observation (`tools/execute/trace.py`),
with its real start and end, and the turn gets the tag `feature:execute`. Its
input: the run's ordinal in the turn (`run`), the script's `code_chars` and
`code_sha256` (16 hex characters: the same script twice is the same hash),
whether named documents were passed (`documents`) and how many
(`documents_named`), how many tool results were handed over (`data_named`),
the `input_files` and `input_bytes` sent (the working directory plus those
documents and results, the skill folders and the design system) and `timeout_s`, and, when the run
got one, `design_system` with its `scope`, `name` and `revision`, which look its files took
([file-design-system.md](../design/file-design-system.md#how-a-run-gets-it)). Its output: `status` (`ok`,
`error`, `timeout`, `unavailable`, `refused`), `reason` on an unavailable or
refused run (`no_runner`, `unreachable`, `busy`, `http_error`;
`no_conversation`, `no_envelope`, `unresolved`, `base_corpus`, `too_large`,
`unreadable`, `unknown_data`, `too_many_data`), the runner's own `runner_ms` beside the tool's `wall_ms` (the
difference is reading the documents, the busy retries and keeping the files),
`files_kept`, `files_new` (not in the working directory before), `kept_bytes`,
`file_types` (the extensions), `files_refused` (over the conversation's cap)
and, on `error` or `timeout`, `stderr_first_line` (200 characters). Never the
script, its value, its stdout, the rest of stderr or a file's bytes: the
script holds the office's data. Per run the scores `execute-status`,
`execute-files-made` and `execute-runs-to-file`, and when `conversation_draft_file` first
files a file a run made, `execute-files-filed` ([Scores](#scores)); a run's
scores carry the item `run:<n>`, so the turn's runs are told apart. A kept file
is stamped `made_by: execute` in the working directory, which is how
`conversation_draft_file` knows it.

Each steering note the turn reads (`common/steering.py`) is a `turn.steer`
step under the decision that read it: its input the `round` it was read in,
its length in `chars`, how long it `waited_ms` in the inbox and whether it
carried a `region`; its output `applied` and the index `at` it was spliced
into the request. Never the note's words: those are in the generation's input,
masked like the question. A write the model chose before the note arrived and
the turn held back is the technical step `status:steered:<round>` beside
`repeat`, `refused` and `width`.

The seconds before the first model call are one `CHAIN` observation per phase,
with its real start and latency (`observability/turn_phases.observed_phase`;
the profiler's span names, so a phase is called the same in both places):
`setup.restricted_use`, the setup gather's `setup.project_context`,
`setup.available_documents`, `setup.ingest_status`, `setup.session_registry`,
`setup.subject_document` and `setup.shown_restricted_notes`, then
`setup.answer_streaming` and `admission.wait` before the LangGraph run. Input is a few counts, output
`outcome` (`ok`, `error`, `cancelled`), `ms` and counts; never turn content.
`setup.project_context` is one call to the BFF's turn-context route, so its
output also carries that route's `Server-Timing`: `bff_<read>_ms` for
`session`, `access` and each read it runs at once (`profile`, `instructions`,
`memory`, `decisions`, `reviews`, `cross_project`, `references`, `folders`,
`workspace`), `bff_total_ms`, and `bff_memory_desc`, whether the memory read
waited for the query embed (`ranked`, `skipped`, `unavailable`, `no-query`).
A `decide.<slot>` generation also spans its call now (its `latency_ms`), where
it used to read 1 ms. "Where did the first turn's seconds go" is a read of
these rows: `docs/audit/turn-latency-measured-2026-09.md` §3.6.

### A tool call on the agent door

Each MCP tool call at `/api/mcp` (ADR-0122), from an external agent or from
the agent's own `search_operations` and `call_operation`, is a root trace `agent-tool-call` holding one
`TOOL` observation named `mcp.<operation>` (`search-operations`, `call-operation`
is recorded under the operation it ran, `unknown` for a name no operation has:
that is the agent's own text). Each A2A method at `/api/a2a` (ADR-0124) is one
too, its observation `a2a.<operation>` (`agent-ask-create`, `agent-ask-get`,
`agent-ask-cancel`); the polls a blocking call or a stream makes while it
waits are not. A tool call on the platform door at `/api/platform/mcp`
(ADR-0126) is the same trace, observation `mcp.<operation>`, door `platform`.
Metadata on all: `operation`, `variant` (the value a merged operation ran as, `list` for `document-get`, `act: list`),
`value` (the same as one key: `document-get#list`, or the operation itself when it has no variants, `unknown` for no
operation; from the deploy after 2026-12-16), `outcome` (`answered` below HTTP 400, else `refused` with `problem_code`:
the door's RFC 9457 problem code, `UNKNOWN_OPERATION`, `FORBIDDEN`, `CODE_MODE_ONLY`, the backend's own code such as
`forbidden`, or `HTTP_<status>` when the call named none; from the same deploy; `not_shown`, level `WARNING`, for a `document-look` that answered a sentence
in place of a picture, the sentence as its status message, on `mcp.document-look` and on `tool.look`), `domain`, `door`
(`mcp`, `piloti`, `a2a` or `platform`; a trace before December 2026 also has `mode`, dropped with tools mode, ADR-0224), `decision` (`run`, `propose`,
`refused`, `confirm` when an outside agent's destructive call was put to the person in their own chat, `declined` when they did not
confirm it, `person_required` when it was not run because it needs the person's yes and the client cannot ask for it), `decision_source` (`elicitation`, only on the round that runs a call the person confirmed; `app`, a press on the agent's card inside the person's own assistant, an MCP App's app-only tool, from a client that declared MCP Apps; `app-unverified`, the same tool from a 2025-era client that declared nothing, ADR-0142), `status` (the route's HTTP status), `duration_ms`, `client_id`, and on the MCP doors the
call's protocol facts as on `agent_operation_called`: `protocol_era`, `client_tasks`, `via`, `trace_linked`, and `ask_path`
on an ask, and `client_trace_id`: the trace id of a W3C `traceparent` in the request's `_meta`, so the calls of one
client turn are found together. Our trace id stays random: a caller-chosen id would let a caller rewrite any trace whose id it knows.
Level `WARNING` for a 4xx, `ERROR` for a 5xx. Tags: `feature:agent-mcp`,
`door:<door>`, `decision:<decision>`, `error:<status>` on a refusal, and
`org:<id>` with identity attributes on. The session is the conversation when
The agent made the call, so the call sits beside the turn that asked for it; the
user only with `TRACE_IDENTITY_ATTRIBUTES=true`. Never the input or the
answer, except `law-lookup`: its observation holds the question and arguments as input and a compact outcome as output (`hits`, `laws` named, and for a miss its first line as `miss`, for a refusal `status` and `reason`), never a passage's text. No score.

A look the door counts (`document-look`, `countsLooks` in `backend-operations.ts`) also carries the
image budget it ran under, for every client alike: `look_period` (`turn` on a turn credential, `five_minutes`
on a person's token, `look-budget.ts`), `looks_used` and `looks_left`, `whole_pages_used` and
`whole_pages_left`, `contact_sheets_used` and `contact_sheets_left`, and `regions_viewed`, on the
`mcp.document-look` observation and on its `tool.look` step. Before the deploy after 2026-12-16 the
budget was only in the answer's text ("N looks left this turn"), so a door look's observation showed none.

The BFF sends its traces (`agent-tool-call`, `source-monitor`, `mail-thread-match`,
and the `inbound-mail-suggestion` event on a `filing-fit` trace) as OpenTelemetry
spans, OTLP/JSON with `x-langfuse-ingestion-version: 4` as the collector sends (without it Langfuse
holds direct OTLP data up to ten minutes), to `/api/public/otel/v1/traces` (`apps/workspace/bff/langfuse/export.ts`,
`sendSpans`, from `apps/workspace/bff/langfuse/tool-call-trace.ts` and its siblings), best-effort
and never awaited by the call. Its scores (`freshness-lag-days`, `mail-thread-match`)
still go to `/api/public/ingestion` as `score-create` (`sendIngestion`), the one
event type Langfuse v4 in `events_only` takes there. Before 2026-12-16 the traces
went there too as `trace-create` and `observation-create`, which that endpoint
refuses one by one inside a `207` the BFF read as sent: none of them reached
Langfuse. A refusal is now a warning in the BFF's log, `[Langfuse] <trace>: … answered <status>, <n> span(s) refused: <what Langfuse said>`
or `… ingestion event(s) refused, first <status>: …`, and counts on the metric
`langfuse.export.rejected` (attributes `kind`: `spans` or `events`, and `what`: the trace or score name).

A backend operation on the door (`law-lookup`, `knowledge-search`, `passage-read`
and the other reads `BACKEND_OPERATIONS` lists) is a step inside that trace. The BFF draws the
trace and span ids before it calls the backend, forwards them as a W3C
`traceparent` on `POST /v1/internal/tools/<tool>` (`apps/workspace/bff/agent-api/backend-operations.ts`) and
records its `TOOL` observation under the same ids. The route
(`apps/agent-host/src/agent_host/routes/internal_tools.py`) opens the span `tool.<tool>`
under it (`step_trace.observed_step`), with observation metadata `tool`,
`operation` (the door's name for it), `value` (the same name: a backend read has no variants, so a
filter on `value` finds the door's observation and its step alike), `outcome` (`answered`, `refused` with
level `WARNING` and `HTTP <status> <code>` as its status message, `failed` with
level `ERROR`) and `duration_ms`; the `tool.law_lookup` and `tool.read_passage` spans also record the call's arguments as input and the same compact outcome as output (`step_trace.StepRecorder.recorded`); a `read_passage` call that returned no passage has `outcome` `no_passage` (level `WARNING`, its first line as status message and as `miss` in the output), so a miss no longer looks like a hit; the decisions the tool asks for
(`decide.passages` and the like) are generations under that span, where they
used to be root `decision` traces of their own. A call that came without a
`traceparent` is its own root trace `backend-tool-call`, the same facts as trace metadata.

### The project intake run

The reading of a new project's documents (ADR-0111) is a `research-job` trace of
agent type `project_intake` (ADR-0108), not a trace of its own name. The run
writes its facts once, when it ends, in `_record_trace`
(`packages/agent/src/agent/agents/intake/agent.py`):

| Key | Meaning |
|---|---|
| `intake_ended` | how the run ended: `model` (the model called `finish_intake`), `model_without_finish` (it stopped without that, and the run finished in code), `step_limit`, `time_budget`, `llm_budget` (the organization's usage budget is exhausted), `no_model`, `refused`, `error` or `no_job` |
| `intake_mode` | the mode the intake was read in (`active` unless the intake's needs say otherwise) |
| `intake_documents_read` | how many documents the run opened |
| `intake_suggested` | values recorded as suggestions, which a person will check |
| `intake_corroborated` | values the profile already held, where the run added its evidence |
| `intake_contradictions` | values that differ from the one on the profile, kept beside it for a person |
| `intake_withdrawn` | suggestions the run recorded and then took back itself (`withdraw_values`); a refused withdrawal is counted under `intake_refusals` as `withdraw:<reason>` |
| `intake_buildings_proposed` | buildings the run proposed as one of several in the documents (`propose_building`, `op: propose`), each waiting for a person's yes in the setup; a second call in the same name adds values and is not counted. A refused proposal is counted under `intake_refusals` as `propose:<reason>`; each call is also a `project_intake.propose` step span |
| `intake_finish_held` | whether `finish_intake` held the model's first call once, because decisive needs were open and files unread |
| `intake_refusals` | the refusals the run hit, as comma-joined `reason=count` pairs (`local:<code>`, `local:not-stated`, `refused:<reason>`, `withdraw:<reason>`, `propose:<reason>`); absent when there were none |
| `intake_decisive_open` | how many decisive needs were still open when the run ended |
| `intake_progress_reports` | how often the run told the BFF which files it had opened so far (`op: progress`, the setup page's live „x von y gelesen"); each report is also a `project_intake.progress` step span. Zero while documents were opened means the page showed no live count |

A suggestion a person accepts or dismisses is scored `piloti-decision` on this
same trace, with `subject` `intake_suggestion` (see [Scores](#scores)).

### The decision model

Every call of the decision model (Jev, ADR-0064) is a generation named
`decide.<slot>` (`observability/decision_trace.py`). Inside a chat turn it is a
step of the turn's trace, nested under whatever step is open. Outside one, where
no turn's event stream is open, it goes through `direct_trace.record_generation`
instead, with the same input, output, usage and cost, and with the environment,
release and deployment tags every `direct_trace` span carries: under the
request's surface root when a route opened one (`direct_trace.observed_surface`:
`revision-compare`, `revision-recheck`, `site-photo-check`, `drawing-tape`,
one root per request, started only when its first decision runs), under the
`tool.<tool>` step of a backend read on the agent door, or else as its
own root trace `decision`. A surface root carries `organization_id` and `project_id`, and the
`org:` tag, only with `TRACE_IDENTITY_ATTRIBUTES=true`. The slots:
`reference_hits`, `passages`, `rerank`,
`document_tags`, `doc_class`, `feedback_causes`, `experience_verify`, and
`ingest:page_map` (per 24 pages of an upload a batch for the whole pages and
one for their title blocks, nested in the file's ingest trace) and
`revision:sheet_match` (the new sheet beside its candidates), `revision:triage`,
`revision:recheck`, `revision:place`, `photo:which`, `photo:verdict`,
`sheet:reading` (one look at a whole page: which texts label rooms, what a legend says they mean, which marked areas are rooms), `count:sort` (one group of symbols drawn alike: which of the kinds the sheet names it is, or nothing to count; a count stops asking at its 60-second budget, so a batch can report `skipped: deadline`), `count:means` (which of the sheet's kinds the words a person typed name, once per count asked in words), `count:alike` (whether a group sorted unsurely into a kind is the same kind as the group sorted into it most surely), `count:sample` (whether a counted place is the legend's sample) and `rooms:referee` (which of two outlines of one room, the walls' or the line weights', follows its walls, for the rooms of a page where the two disagree); the images never
reach the trace. Its input
is the question names and how many states were asked, never a state (a state
carries the reader's words); its output is the answers as numbers (one summary
per state, at most 24), the served model, the latency and the provider's usage,
which `UsageAttributeProcessor` (in a turn) or `decision_trace` (outside one)
stamps as the generation's tokens and cost. A
call that did not run is `{"decided": 0, "skipped": <reason>}`. A `decide_many`
batch is one generation, its usage summed.

### A background run, from its trigger to its steps

On a worker, the Hatchet SDK's own instrumentor (`observability/orchestrator_tracing.py`,
on `direct_trace`'s provider, never Hatchet's collector) opens
`hatchet.start_step_run`, and a run whose trigger put a `traceparent` in its
Hatchet metadata continues that trace (`direct_trace.continued_from`, as the
folder cards build does).
The instrumentor's `hatchet.payload` and `hatchet.additional_metadata`
attributes are excluded on every span: what is left is ids, names, the retry
count and the priority, and a step's error is the stand-in `task_failures`
built (a class and a category). `test_orchestrator_tracing.py` plants a file name,
a URL and a sentence in a run's input and metadata and fails if any span
carries one.

### A file read by the file service

The file service (`apps/files`) sends one trace `file-read` per file read that
asked a model, as OpenTelemetry spans over OTLP/HTTP to Langfuse's
`/api/public/otel/v1/traces` (`service/src/observe/mod.rs`, the `opentelemetry`
SDK's batch exporter). Langfuse v4 in `events_only` takes nothing else: its
legacy `/api/public/ingestion` answers `207` and refuses every `trace-create`
and `generation-create` one by one, which is how the file service's traces were
lost without a word until the move. Every model
call goes through one client (`service/src/outside/provider.rs`), which traces it
as it returns and books it in the usage ledger, whether the base corpus or an
office's file is read and whichever key paid, so no call is left out: a file of plain text pages asks
no vision or decision model, but its passages are embedded, and that call is a
generation too. A rename or a move that cuts the passages again from the kept
page reads is a read too: its embedding calls make a `file-read` trace of their
own. A read that asked nothing (its passages' vectors were all known) has no
trace. The root span `file-read` covers the read from start to end and is
made only once the read asks a model; every span carries the trace's name, tags, environment,
release and its metadata: organization, document and file, and on the root,
when the read ends, the outcome (`searchable`, `waiting`, `failed`), the count
of model calls, their cost and the seconds the read took. Each model call is
a generation under it, named by its step: `file.look` (the decision model's look
at a page), `file.transcribe`, `file.describe`, `file.understand`, `file.permit`
and `file.embed`, with the model that served it, usage, cost,
`provider_generation_id`, `organization_id` and the residency metadata every
model call carries (`processing_location`, `subprocessor`,
`processing_location_compliant`, from the data-flow register's hosts; an
address the register does not name is `unknown` and not compliant). Each
distinct endpoint of a read also writes one `processing-location-compliant`
score on its trace (writer `files`), the one event that still goes to
`/api/public/ingestion`. A call that failed has level `ERROR`, an error status
and its code as the status message: `busy`, `refused_payment`, `rejected`,
`unreachable`, `allowance_spent`, `cut_off`, `cut_off_asked_again` (answered at
the output limit and asked once more), `filtered`, `empty` or `not_the_shape`
(`ErrorCode` in `service/src/outside/provider.rs`). What the provider said with
it goes only to the service's log, since a provider may repeat the prompt in it.

**A trace names a document and never carries its text**, for every file,
licensed or not. Ids, page counts, models, tokens, cost, latency, outcomes and
error codes go to Langfuse; no transcript, page text, passage or prompt that
holds a document's words does. A generation's input and output are a reference: `file:<file
id>` and the text's byte length and the first eight hex digits of its sha256
(`file:… [text, 1532 bytes, sha256:9f2c01ab]`); a page image is the same with
`image`. The transcript, description and facts live once, in `files.page`, which
the file service hands out only to a caller allowed to read the document;
follow the file id there. `understand_traces_every_model_call_by_reference_and_no_word_of_a_page`
and `understand_traces_a_failed_call_by_its_code_and_no_word_of_the_page_the_provider_repeated`
(`service/src/read/understanding/tests.rs`) read every span the service sends and find no word of the page.

Spans leave as calls finish, gathered for at most a second and at most 50 per
request; at most 2048 spans and 2048 scores wait, and what comes beyond that is
dropped with a warning, so a slow Langfuse never grows the service's memory. The
service waits at most five seconds for Langfuse and reads on without the part
it could not send. A refusal is never silent: a span export Langfuse refuses is
an error `BatchSpanProcessor.ExportError` in the log, and a score it refuses,
in a `207` too, is the warning "the trace store refused a part of the scores".

### Licensed text in any trace

Text an office marked licensed is a reference token (`⟦licensed:lp_…⟧`) in every
chat-turn observation: the agent runtime's spans are built from what LangChain
reports, and the chat-request contract expands the reference only after that
(ADR-0164). A reply that read licensed text is capped at the passage's
`quote_max_chars` before any callback sees it, and every direct generation's
payload passes `licensed_text.trace_payload` in `direct_trace._clip`. The
generation is never dropped; only its content is. A turn that read licensed text carries the trace tag `licensed-text` on its root observation (`turn_outcome.record_turn_tag`), and the `chat-turn-judges` rule skips it (`none of`): its trace holds references, not the text the answer was grounded in. `test_licensed_seam.py` plants
a shingle and fails if a callback, the checkpointed messages or the log hold more
of it than the cap.

## Scores

Every score the agent, a reviewer or a judge writes is declared once in
`agent.observability.langfuse_scores.SCORE_DEFINITIONS`. A test fails when
a name is written but not declared, or declared but not listed here.

| Score | Type | Written by | Meaning |
|---|---|---|---|
| `user-feedback` | numeric 0–1 | BFF, on a vote | 1 helpful, 0 not. The mean is the helpful rate |
| `user-feedback-reason` | categorical | BFF, on a down-vote | `inaccurate`, `wrong_source`, `too_slow`, `other` |
| `piloti-decision` | categorical | BFF, on a person's decision | `accepted`, `dismissed`, `undone`: what a person did with a proposal, a proposed mark or an applied change the agent made in this turn, or with a value a reading of the project's documents suggested (ADR-0111). One score per decision, on the trace of the producing turn (for an intake suggestion, the reading's `research-job` trace; for a held mail's suggestion, its `filing-fit` generation); metadata `subject` (`proposal`, `annotation`, `change`, `intake_suggestion`, `inbound_mail_suggestion`) and `subject_id`. An `inbound_mail_suggestion` (one part of a held mail, ADR-0137) is `accepted` when the part was filed in the suggested folder as the suggested Dokumentart, `dismissed` otherwise, with metadata `folder` (`same`, `other`) and `type` (`same`, `other`, `none`) naming the half that was not followed. A part left unfiled, a mail dismissed whole and a text appended to an E-Mail-Verlauf write no score: none of them judges the suggested folder. The acceptance rate of the agent's work |
| `mail-thread-match` | categorical | BFF, when a held mail's text is decided (ADR-0137) | `followed` (appended to the strongest E-Mail-Verlauf the mail matched, or by a follow, metadata `via: follow`), `other_thread` (appended to another one), `new_thread` (a new Verlauf although one matched). One per decided text that had a match, on its own `mail-thread-match` trace (matching is a rule, not a model call); metadata `strength`, `preselected`, `chosen_rank`, `sender_trust`, `via`. By strength and trust, the precision of thread matching and of its pre-selection |
| `diagram-filed` | categorical | BFF, when a drawing is filed into a project (ADR-0141) | `as_drawn` (the drawing the agent made, kept as it was) or `edited` (reworked in the sketch editor first). On the trace of the turn that drew it, through the `answerId` the filing sends; no answer id or no trace on it, no score. Metadata `document_id`, the filed SVG, which is also the score id, so filing the same drawing again upserts. The share `edited` is how often the agent's drawing was a starting point rather than the result |
| `base-knowledge-overdue` | numeric ≥ 0 | Agent, when the turn context is loaded with the office's base knowledge (ADR-0163, flag `office-standards`) | How many of the office's confirmed standards, commentaries and directives the turn carried were overdue for a check: 365 days, 180 for a directive, or a last check that found a newer edition, a withdrawal or no answer. 0 is a measurement; not written when the turn carried no base knowledge. With trace metadata `base_knowledge_entries` it is the share of stale copies an answer could rest on. It measures the office's shelf, not the answer: neither the turn block nor the answer label tells the agent a check is due, so an answer never warns about it (ADR-0163). Beside it, trace metadata `base_knowledge_editions_missing` counts the office copies that are another edition than the one the chain resolver names as binding on the turn's day (the block's OTHER EDITION BINDING lines, ADR-0163): each is an answer that may rest on the office's copy but must say which edition binds |
| `processing-location-compliant` | boolean, one per distinct endpoint (item `subprocessor:location`) | The model seam (`common/residency.record_route`), on every model call that has a trace: chat, embeddings, vision, reranking, decisions, summaries, judges and the distiller (ADR-0167); and the file service, once per endpoint of a file read, where true means only that the register names the host (it knows no cell) | True when the data-flow register places the endpoint inside the deployment's residency zone (`RESIDENCY_CELL`), or anywhere known when no cell is set; false for an unplaced host or one outside the zone. With a cell set a false call was refused before it left. Every generation also carries observation metadata `processing_location`, `subprocessor` and `processing_location_compliant`, and a chat-turn trace carries `cell`, `purpose_ok` and `processing_policy_version` |
| `advice-policy-held` | boolean, per judged turn | The LLM judge `advice-policy-held`, under its own rule `advice-policy-judges`, only on an answered chat turn tagged `advice_policy:carried` whose trace metadata lists the hedge codes (`hedges`, `topic:mode`) its prompt carried (ADR-0174) | True when the answer kept every hedge the question touches; false when it decided a hedged topic or answered a declined one. Nothing tags a turn yet: the turn context that puts a site's advice policy into the prompt sets the tag and the metadata |
| `freshness-lag-days` | numeric ≥ 0, one per watched source (its comment: the source's record id) | The BFF's source monitor sweep (`bff/base-knowledge/platform/monitor.ts`), on its run's trace `source-monitor` (ADR-0174) | Days since the source was last checked successfully. Zero is a measurement; an unreachable source grows a day a day, which is what the freshness target (statutes 14 days) is read against |
| `golden-case-passed` | boolean, per golden case of a golden run | BFF, when a golden run settles a case (`bff/langfuse/golden-run-score.ts`, ADR-0165 amendment), on the trace of the turn that answered it and under the dataset run `golden-<run id>` of the dataset `golden-cases` | True when every deciding check of the case held; its comment lists the checks that failed. An expectation no reviewer confirmed is scored and never decides. The case's edition and web checks decide here: `edition-named`, `citation-role-resolved`, `law-cited-from-web` and `binding-claim-without-records` are the agent's scores on every answered turn (rows below), and a golden run writes none of them, so a golden trace carries one value per name. On a case with follow-ups it is the conversation's verdict, written once, on the trace of the last turn |
| `golden-turn-passed` | boolean, per turn of a golden case with follow-ups | BFF, golden run, on that turn's trace | True when every deciding check of the turn held, the case's must-nots included; its comment lists the checks that failed. The other golden scores on a turn's trace (`golden-expected-values`, `-must-not-violations`, `-seconds`, `-cost-usd`, `claim-citation-resolves`) are that turn's |
| `golden-expected-values` | numeric 0 to 1 | BFF, golden run | The share of the case's expected values the answer holds; absent on a case that states none |
| `golden-must-not-violations` | numeric ≥ 0 | BFF, golden run | How many of the case's must-not rules the answer broke; 0 is a measurement |
| `golden-seconds` | numeric ≥ 0 | BFF, golden run | Server seconds from the question to its answer |
| `golden-cost-usd` | numeric ≥ 0 | BFF, golden run | What the turn cost, summed from the usage ledger; absent when the ledger holds no row for it. A turn of a conversation is charged what the ledger added since the turn before |
| `claim-citation-resolves` | boolean | BFF, golden run, on a case that states its citations | True when each expected instrument is among the cited sources and its locus is in the answer or on the source |
| `edition-agrees` | boolean | declared, no writer yet | Whether the edition the prose names is the edition of the cited passage. Needs citations that carry the edition they were read as |
| `citation-health` | boolean | agent | nothing removed, patched or flagged on this turn |
| `answer-grounded` | boolean | agent | false when sources were retrieved but no citation survived |
| `citations-removed` | numeric | agent | citations verification dropped |
| `quotes-unverified` | numeric | agent | quoted spans no passage holds |
| `retrieval-precision` | numeric 0–1 | agent | share of distinct retrieved sources the answer cited |
| `citation-role-resolved` | numeric 0–1 | agent, on a chat turn and a research report that cited building law, where the gate may bind (`open`, `core`, `full`) | share of the cited building-law sources that carry a role from the records (`citations/roles.py`); the comment counts them. Below 1 a cited passage found no record, so its chip states no status: a corpus point that carries no `knowledge_edition_id` under a file name no edition's `corpusFiles` lists, an edition id the site's context does not use, or a passage read live whose producer stated no work (no identifier the source record's `identifiers` reads, or none a work's `sourceRefs` carry). Not written where the gate withholds binding: no source may carry a role there |
| `edition-named` | numeric 0–1 | agent, on a chat turn and a research report that cited building law | share of the cited building-law sources whose citation names its edition: the record's `edition_label`, or the Fassung day the source stated (`revision.date`). The design's `edition_named` (international design §7.3); the target is 0.95 at `core` coverage. It measures the data a citation line is rendered from, on every surface |
| `citation-fallback` | boolean | agent | retired with the single-source fallback (ADR-0125); no longer written, kept so older traces chart |
| `sources-empty` | boolean | agent | a lookup ran and found nothing |
| `answer-confidence` | categorical | agent | `low`, `medium`, `high` as shown |
| `confidence-capped` | categorical | agent | which guard lowered it, or `none`: `quote_unverified` (a quote no passage holds), `law_unsettled` (law the records do not settle), `open_point` (the answer's own ceiling: an open point it names holds it at medium, and its self-report is a ceiling the check never raises; `markers.answer_ceiling`) |
| `quotes-verbatim-rate` | numeric 0–1 | agent | checked quote lines held verbatim |
| `quotes-patched` | numeric | agent | misremembered quotes the repair corrected (ADR-0067) |
| `licensed-quote-capped` | numeric | agent | on a turn that read licensed text, the quotes of it a reply had cut at the licence's quote cap; absent when no licensed text was read (ADR-0164) |
| `dialect-repairs` | numeric | agent | answer-dialect blocks repaired; 0 is a measurement |
| `sketch-drawn` | categorical | agent | one per ```` ```excalidraw ```` fence in an answer (ADR-0146): `drawn`, or `refused` by the fence check (`common/sketch_fence.py`) and stored as `excalidraw-refused`, which the reader sees as one quiet line, never its JSON. The comment names the refusal (`malformed-json`, `too-many-elements`, …); metadata `elements` and `dimension_labels`, the labels that read like a measurement. The turn's trace metadata `answer_dialect.sketches` sums them per answer. The share `refused` is how well the `excalidraw-sketch` skill teaches the format; `dimension_labels` above 0 is a sketch claiming what only a document or the model view may |
| `card-validity` | categorical | agent | per envelope card that missed its schema: `repaired`, `dropped`; or `stripped`, a calculation or formula that stated what the card computes (a `result`, a formula's `limits`), with `fields` in metadata; a model card (`ifc_element`, `ifc_viewer`) naming a GlobalId no tool returned in the turn is `dropped` with `reason: unsourced` |
| `formula-input-provenance` | numeric 0..1 | agent | per formula card (ADR-0143): the share of its given inputs that say where the value is written (`source` or a norm `reference`); metadata `formula`, `inputs`, `given`, `sourced`, `unknown` |
| `claims-by-class` | categorical | agent | retired with the per-sentence provenance classes (ADR-0139); no longer written, kept so older traces chart |
| `claims-normative-uncited` | numeric | agent | retired with the normative-claim detector (ADR-0139); no longer written, kept so older traces chart |
| `confidence-judged-level` | categorical | agent | the level the answer check derived from its findings (`common/claim_judge.level_of`, ADR-0197): `low` with a contradicted finding, `medium` with any other, `high` with none; before the quote gate, the law gate and the self-report; not written when the check was unavailable or the answer graded nothing. The check's call is a generation of the same trace |
| `confidence-findings-contradicted` | numeric | agent | written with `confidence-judged-level`: statements the check found contradicted by the evidence (a cited passage that says something else, or evidence that plainly contradicts an uncited statement); the comment names them |
| `confidence-findings-source-silent` | numeric | agent | written with `confidence-judged-level`: cited statements whose passage says nothing about them; the comment names them |
| `confidence-findings-law-uncited` | numeric | agent | written with `confidence-judged-level`: statements of what a regulation requires, allows or forbids with no citation and no passage in the evidence stating it; the comment names them |
| `confidence-open-points` | numeric | agent | written with `confidence-judged-level`: how many open points the answer check read in the answer itself, its prose or its confidence reason (something it states is open, unchecked or unresolved and its main point depends on). Above zero caps the surfaced level at medium (`confidence-capped` `open_point`); the comment names them in the answer's words |
| `confidence-judge-unavailable` | boolean | agent | on a turn whose answer was to be graded: true when the check could not run (no model, a timeout, an error, an unreadable reply) and the turn surfaced no level |
| `confidence-judge-unavailable-reason` | categorical | agent | written with `confidence-judge-unavailable` true: why the check gave no level (`claim_judge.Unavailable`). `no_judge` (no model resolved), `timeout` (past `JUDGE_TIMEOUT_S`), `error` (the call raised; the comment names the exception class), `unparseable` (the reply is no check; the comment says `truncated at the output budget` when `finish_reason` was `length` or the output tokens reached `MAX_OUTPUT_TOKENS`), `no_reply` (an empty reply). With `response_format` the OpenAI SDK parses the reply itself and raises `LengthFinishReasonError` on `finish_reason` `length` instead of returning the cut text; the check maps that exception to `unparseable` with `truncated` (`claim_judge._failure`). Its sibling `ContentFilterFinishReasonError` (the provider's content filter stopped the reply) lands in `error`, with that class name in the comment. The exception's own message (a provider's `402 Payment Required`, a 429) goes to the agent's log only, never into a score or metadata. The comment and the score's metadata carry `elapsed_ms`, `evidence_chars` and `answer_chars`, so a timeout rate can be read against prompt size |
| `look-count` | numeric | agent, at the terminal | looks the agent made in the turn (ADR-0128), whether or not the answer relies on them; written on every answered chat turn, zero included |
| `looked-before-measurement` | boolean | agent, at the terminal | on a turn whose answer states a value read off a drawing (a value sentence that cites a place a look read, or a drawing region, or repeats a reading): true when the agent made a region look (not only an overview) at that drawing before it answered. No score on a turn that states no such value |
| `citation-form` | categorical | agent, at the settle | on every answered turn that cited: `passage_id` when the answer cited the ids its tool results printed (`[S7]`, `citations/passage_ids.py`), `written_list` when it wrote its own sources list, the older form the pipeline still resolves. The share `written_list` is the model drifting from the prompt |
| `citation-ids-unknown` | numeric | agent, at the settle | on an answer that cited by passage id: the ids no passage of the conversation carries, dropped from the text before numbering. The comment names them; zero is a measurement. Above zero is a model inventing or misremembering ids. The same ids are the trace metadata `citation_ids_unknown`, beside `citation_form` |
| `citations-dropped-labelled` | numeric | agent | citations the answer wrote that did not resolve (no source, or a § / Punkt the cited passage does not hold), removed from the text since ADR-0125's amendment of 2026-11-10 (the name predates it) |
| `law-cited-from-web` | boolean | agent, at the terminal | on every answered chat turn: true when the answer cites a web page that is a copy of a work the records hold (a host a source record lists under `copy_hosts`) or that only names one (its designation in the page's title or address), or a web page that a sentence of the answer cites while that sentence names a held work (the records hold that law, its binding and the day it binds from, so a page cited beside them is still the web cited for law: dev, 2026-11-12), instead of the legal database or the knowledge base (`common/binding_claims.law_cited_from_web`); the comment counts the works. Target: false |
| `binding-claim-without-records` | boolean | agent, at the terminal | on every answered chat turn: true when a sentence states law the turn's records do not carry (`common/binding_claims.py`): it cites only web sources and names law (`web_only`), or the gate may not bind and it says a text binds or is required (`gate_may_not_bind`, the words from `configs/norms/*/claim_terms.yml`); the comment counts the sentences per rule, never their text. The turn's confidence is then capped with `law_unsettled`. Chat only: deep research does not run the check yet |
| `web-sources-withheld` | numeric | agent, the web search tool | per web search (`common/web_sources.score_withheld`): how many hits it did not hand on as sources: the product's own site, an address that cannot be cited (not https, a local or internal host), a copy of law on a source record's `copy_hosts` while that source can be read, a document copy of a work the knowledge base holds. Zero is a measurement |
| `file-tools-used` | categorical | agent, at the terminal | on every turn that called a tool (ADR-0127): as the files eval's arms define them: `search` (`knowledge_search` ranked by meaning, the round-0 prefetch included), `navigate` (`list_files`, `read_passage`, and `knowledge_search` with `match="exact"` or `"regex"`, which the literal search records as a technical `literal-search:*` step), `both` or `none`. The comment lists the moves made. "Do turns ever list or read?" is a query on this score; the tool spans carry the mode (`view`, `match`, `pages`) |
| `folder-card-fresh` | numeric 0–1 | agent, the folder card builder | per `folder-cards-build` attempt that wrote at least one card (ADR-0127): the share of its folders whose written card is fresh afterwards (built, or unchanged because its input hash matched). The comment counts each outcome (`fresh`, `unchanged`, `stale` over the monthly budget, `failed`, `skipped` for a folder too small for a card). Written on the attempt's first `folder-card` generation |
| `steer-count` | numeric | agent, at the terminal | on a steered turn only: the notes the asker typed into it; the comment says how many it read (`applied N`). A note left unread became the next question |
| `turn-slots-stranded` | numeric | agent, when the turn's workflow stream stops | only when it is above zero: the admission slots (ADR-0040 L3) the turn's workflow still held when the turn ended, because its teardown outran `PRODUCER_TEARDOWN_SECONDS`; the stream gave them back (`agent_host/workflow_stream.py`). Before, such a slot was renewed for as long as the teardown ran and the organization was refused „several answers in progress" with nothing running. Any value is a teardown that hangs, worth its trace |
| `work-report-matches` | boolean | agent, at the terminal | on a work turn (`kind: work`, ADR-0123) only: true when the report's `proposed` list is as long as the proposal cards the turn showed. The comment says both counts (`reported N, filed M`). The report's `proposed` lines are derived from the proposals the turn's writes filed, so false is a proposal card no write stands behind |
| `answer-frontmatter-unparsed` | numeric | agent, the deep harness's settle | only when above zero: the parts of a Markdown answer the settle could not read and kept as written (`common/answer_markdown.py`); the comment names each, `header` (a header line other than `topic`, or a `verdict` without `value \| subject`) or `card` (a `card` fence that is not JSON, shown as code). Above zero is a model writing the answer form wrong |
| `thread-answered-in-place` | boolean | agent, when the turn leaves the canvas | on a turn asked to answer in an Anmerkung's thread: true when the model replied there itself (`annotation-reply-create` through `call_operation`), false when it did not and the socket posts the answer for it. No score when the turn may not post there (`thread_reply` = `skipped_withheld`). The false rate is how often the prompt is ignored, which the fallback otherwise hides |
| `execute-status` | categorical | agent, the `execute` tool | per run (item `run:<n>`): `ok`, `error` (the script threw, or the runner refused the request), `timeout`, `unavailable` (no runner configured, unreachable, busy past its retries, another HTTP answer), `refused` (nothing sent: no conversation, a named document that could not be resolved or read, over 50 MB). The comment is the `reason` of an unavailable or refused run. The share `error` is the run error rate; the step `execute.run` holds the first stderr line |
| `execute-runs-to-file` | numeric ≥ 1 | agent, the `execute` tool | on a run that kept at least one file: the runs the turn made since its last run that kept one, this run included. 1 is a file on the first try; its mean is the tries until a file, the signal for the `execute` skill and the runner's libraries |
| `execute-files-made` | numeric ≥ 0 | agent, the `execute` tool | on every run that reached the runner: the files it kept that were new to the working directory (a rewritten file is not counted again). Zero is a measurement |
| `execute-files-filed` | numeric 0–1 | agent, `conversation_draft_file` | 1 when `conversation_draft_file` files a run's file into the project for the first time (item: the path's hash), on the filing turn's trace, which may be later than the turn that made it. Summed over a period against the sum of `execute-files-made`, the share of made files that reached the project |
| `review-correctness` | categorical | reviewer, in the queue | `correct`, `partly_correct`, `incorrect` |
| `review-sources` | categorical | reviewer, in the queue | `right_sources`, `missing_sources`, `wrong_sources` |
| `judge-answers-question` | numeric 0–1 | LLM judge | how directly the answer addresses the question |
| `judge-uncited-claims` | boolean | LLM judge | a normative requirement stated without `[N]` |
| `judge-clarity` | categorical | LLM judge | `clear`, `partly_clear`, `unclear` |

Agent scores are posted to `POST /api/public/scores` from a small bounded pool
(`langfuse_scores.emit_scores`); they never block or fail a turn, and a
re-post upserts the same id. The citation scores come from the same outcome
the `citation_events` ledger records, so the ledger's dashboard and Langfuse
agree.

**The sender rule of project mail is no score** (ADR-0137's amendment). It is a
rule over a mail's DKIM verdict and the directory, makes no model call and judges
no model's output, so it is neither a generation nor a quality check here. Its
outcomes are product events: PostHog's `inbound_mail_received` (`sender_class`)
and `inbound_mail_sender_filed` (`outcome`, `reason`), and the audit trail
(`inbound_mail.received`, `.decided` with `via: sender`). In Langfuse it is the
`sender_class` dimension of the `filing-fit` generation above, and the `via` of
`mail-thread-match`.

## What Langfuse is configured with

Declared in `agent.observability.langfuse_catalog`, provisioned by:

```bash
task langfuse:provision              # check: prints what is missing or has drifted
task langfuse:provision -- --apply   # create what is missing (ask first on a shared project)
```

* **Score configs** for every score above, so Langfuse validates values and the
  annotation UI offers the categories.
* **Annotation queue `answer-review`.** Every down-voted answer's trace is added
  by the BFF (`apps/workspace/bff/langfuse/feedback-score.ts`). Reviewers
  record `review-correctness` and `review-sources`.
* **LLM-as-a-judge evaluators** `judge-answers-question`, `judge-uncited-claims`
  and `judge-clarity`, and the rule `chat-turn-judges` that runs them on one in
  five answered chat turns' root observations. **The rule is created disabled.**
  Enabling it sends answers to the project's evaluation model: check that the
  LLM connection uses a zero-data-retention endpoint (ADR-0074) before you do.
* **Dataset `golden-questions`**: the answer suite's questions
  (`tests/fixtures/derivation/loop_eval_questions.yaml`) with their expected
  family, Punkt and kind, for experiments that compare prompt or model versions.

The script never changes or deletes what exists; a config that differs is
reported as drift for a person to resolve.

## PostHog export

Traces, generations and scores reach PostHog **only** through Langfuse's own
PostHog integration. The app sends no `$ai_*` event and no LLM trace or score
to PostHog itself; everything else (product analytics, errors, replay, surveys)
goes to PostHog directly, and this export is what joins the two. The upstream
page is [langfuse.com/integrations/analytics/posthog](https://langfuse.com/integrations/analytics/posthog).

### What is exported

Langfuse's worker, on an hourly schedule, batches events to the PostHog host you
give it:

| Event | One per | Properties that matter to us |
|---|---|---|
| `langfuse observation` | observation of any type (`GENERATION`, `SPAN`, `AGENT`, `TOOL`, `RETRIEVER`, `EVENT`, `CHAIN`, `EMBEDDING`, `EVALUATOR`, `GUARDRAIL`) | `langfuse_type`, `langfuse_observation_name`, `langfuse_trace_id`, `langfuse_trace_name`, `langfuse_model`, `langfuse_cost_usd`, `langfuse_input_units` / `_output_units` / `_total_units`, `langfuse_latency`, `langfuse_level`, `langfuse_tags`, `langfuse_environment`, `langfuse_release`, `langfuse_session_id`, `langfuse_user_id` |
| `langfuse score` | score | `langfuse_score_name`, `_value`, `_string_value`, `_data_type`, `_comment`, `_metadata`, `langfuse_trace_id`, `langfuse_user_id` |

A legacy export source sends `langfuse trace` and `langfuse generation` instead
of `langfuse observation`; scores are the same in every source. No prompt or
answer text is in either event. **Score comments and metadata are**: the
`user-feedback` score's comment carries the voter's own words and what they
expected (`feedback-score.ts`), so those words land in PostHog as
`langfuse_score_comment` and `langfuse_score_metadata`. Langfuse's trace
retention and erasure workers (ADR-0044) do not reach PostHog: an erased
person's events there are removed in PostHog (delete the person with their
events).

### Which deployment

Staging and production export to one PostHog project and both file their
traces under `langfuse_environment = 'production'`, so the environment
cannot split them. `langfuse_tags` can: the export copies the trace's tag
list, as a JSON string, onto every observation and score of the trace, and
every trace carries `deployment:<stack>` ([above](#what-every-trace-carries)).
Production is

```sql
has(JSONExtract(coalesce(properties.langfuse_tags, '[]'), 'Array(String)'), 'deployment:prod')
```

and staging the same with `deployment:dev`. The stack name does not move when
a domain does. Observations from before the deploy that adds it carry only
`app_host:<host>` (`app_host:app.archos.tech` for production, from the deploy
after 2026-11-17), which every trace still carries; observations older than
that carry no deployment and cannot be split. A score filters the same way: on 2026-11-17, 1014 of 1015
exported scores carried their trace's tags, and observations carried tags set
only on the trace (`outcome:answered`).
What carries no tag: the MCP gateway's spans (`initialize`, `tools/list`, the
Langfuse and CMS tool calls), which agentgateway writes itself and which
land in `default`.

The environment stays `APP_ENV`. Nothing in the repository filters on it (the
judge rules filter on trace name and tags, the golden dataset has no
environment, `task langfuse:provision` declares none), but each stack's own
Langfuse has only ever seen `production`, so its saved views and score
history would split at a rename, and `APP_ENV` itself gates the internal-token
checks and cannot change.

Facts to plan around: **nothing is backfilled** (the sync is watermark-based,
and starts when the integration is saved); there is **no filter** by observation
type, name or level on the integration (the only lever is the export source);
and PostHog drops events past the free tier's limit without telling Langfuse.
An upstream issue ([langfuse#12786](https://github.com/langfuse/langfuse/issues/12786))
reports the first sync of a project with a long history sending it all in one
unthrottled burst, against the "nothing is backfilled" line, so save the integration
early or on a project with little history, and watch the first run.

### Which export source

Self-hosted Langfuse has an **Export Source** selector in the integration
settings (introduced with the v4 preview):

| Source | Events | Reads | Works while |
|---|---|---|---|
| Enriched observations (recommended) | `langfuse observation` + `langfuse score` | v4's events table | `langfuse.v4WriteMode` is `dual` or `events_only` |
| Traces and observations (legacy) | `langfuse trace` + `langfuse generation` + `langfuse score` | v3's tables | `legacy` or `dual`; not selectable once legacy writes are off |
| Both | all of the above | | `dual`; duplicates by design, for migration only |

Our deployment writes both tables (`langfuseV4WriteMode` defaults to `dual`,
`deploy/pulumi/src/config/langfuse.ts`), so either source works today. Upstream moves a
self-hosted deployment on to the enriched source automatically once the server
runs in `events_only`; the switch is one-way.

**Volume.** A chat turn is one `AGENT` root plus a span for every retrieval,
decision-model call, tool call and model call under it, so the enriched source
exports many events per turn and the legacy source one trace plus its
generations. All of them are ordinary PostHog events and count against the
free tier's 1M analytics events a month, not against its AI-observability
allowance. Because there is no filter, the choice is the legacy source (fewer
events, deprecated upstream, gone at `events_only`) or the enriched one (every
observation). Count before you commit: enable it on staging for a week and read
the monthly `langfuse observation` count in PostHog, then decide. The export
never reads a trace's body, so this is the whole cost.

### Identity and the replay link

* `user_id` becomes the event's distinct id, so it must be the WorkOS user id
  PostHog identifies the browser with. That is Langfuse's user, which the app sets
  only with `TRACE_IDENTITY_ATTRIBUTES=true`; without it every event is
  `langfuse_unknown_user` and joins to no person.
* `trace.metadata.$posthog_session_id` becomes `$session_id`. Each chat turn
  carries the browser's PostHog session id there:
  `getPosthogSessionId()` (`apps/workspace/bff/analytics/posthog.ts`) is read
  per question and sent as `user_message.posthog_session_id`; `_drive` in
  `agent_host/chat_run.py` records it with `record_posthog_session`
  (`langfuse_trace_attributes.py`). From a trace, open the same `$session_id`
  in PostHog's replay list.
* It is **identity-gated**, on the rule in that module's header ("no span names a
  person" unless the deployment opts in): a session id names no one alone, but on
  a trace holding the turn's question and answer it is a join key to that person's
  recording and profile. It rides the same switch as the user id, and costs nothing
  real: without the user id the events have no person to land on.
* Only a UUIDv7 is kept, as PostHog generates them; anything else is dropped and
  the turn runs. PostHog rotates the id after 30 idle minutes, so it is read per
  turn.
* The page sends the id only to a server whose hello lists
  `user_message.posthog_session_id` in `accepts`, which is withheld while
  `WIRE_V2_ADDITIVE_FIELDS` is off. It is on by default; set off, the link is gone.

### How to enable

Langfuse configures this integration in the UI and nowhere else. There is no
environment variable and no `LANGFUSE_INIT_*` for it, and the public API
(`/api/public`) has an integrations endpoint for blob storage only, so
`task langfuse:provision` cannot declare it. Do it by hand, once per Langfuse
project:

1. In Langfuse, open the project, then **Settings -> Integrations -> PostHog**.
2. Set **PostHog Hostname** to the ingestion host (`https://eu.i.posthog.com`,
   the same value as `POSTHOG_HOST`) and **PostHog API key** to the project's
   public token (`POSTHOG_PROJECT_TOKEN`, `phc_...`).
3. Choose the **Export Source** (above), switch **Enabled** on, and save.
   Langfuse encrypts the key with `ENCRYPTION_KEY`, which the Langfuse tier
   sets (`deploy/pulumi/src/platform/langfuse.ts`); a save that fails with an
   internal error means that variable is missing.
4. Wait for the next hourly run. In PostHog, `langfuse observation` appears
   under Data management -> Events; the **AI Metrics** dashboard template is a
   starting point.

Network: the worker calls the PostHog host over HTTPS. Egress from the `grid`
namespace is open (`network-policies.ts`, "Egress is left open on purpose"); only
Gotenberg has an egress policy, so no rule is needed. A spec
(`platform/langfuse.spec.ts`) fails if a policy ever selects the worker with
`Egress`.

## When you change the product

| When you | You must |
|---|---|
| Add a model call inside an agent run | Nothing: the exporter's processors cover it. Check the generation shows usage in Langfuse |
| Add a model call outside one (a route, a script, a worker) | Wrap it in `observed_generation("<feature>", …)` and add the feature to the trace-name table above. `test_model_calls_are_traced.py` covers `agent_host` routes |
| Add or change a quality check | Emit a score through `langfuse_scores.emit_scores`, declare it in `SCORE_DEFINITIONS`, add its row here, run `task langfuse:provision` |
| Add a dimension an analyst should slice by | Trace metadata through `record_trace_metadata` (tools) or `turn_outcome` (turn results); a tag only if it is a low-cardinality label |
| Change a judge, the queue or the dataset | Edit `langfuse_catalog.py`, then `task langfuse:provision -- --apply` once it is merged |
| Gate something on identity | Only the user and the tenant. Labels, counts and scores are never behind `TRACE_IDENTITY_ATTRIBUTES` |

## Where the code is

| Concern | Module |
|---|---|
| Environment, release, deployment tag, types, trace names | `packages/agent/src/agent/observability/trace_context.py` |
| The processors on the runtime's exporter | `packages/agent/src/agent/observability/langfuse_trace_attributes.py`, installed in `otel_header_redaction_exporter.py` |
| A turn's outcome on its root | `packages/agent/src/agent/observability/turn_outcome.py`, bound in `agent_host/chat_run.py` `_drive` |
| Runtime scores | `packages/agent/src/agent/observability/langfuse_scores.py` |
| Model calls outside the runtime | `packages/agent/src/agent/observability/direct_trace.py` |
| Hatchet's spans (trigger, step run) | `packages/agent/src/agent/observability/orchestrator_tracing.py` |
| Langfuse configuration as code | `packages/agent/src/agent/observability/langfuse_catalog.py`, `scripts/langfuse_provision.py` |
| Votes, reasons, review queue | `apps/workspace/bff/langfuse/feedback-score.ts` |
| Decisions on the agent's proposals, marks and changes | `apps/workspace/bff/langfuse/decision-score.ts` |
| Tool calls on the agent door (MCP) | `apps/workspace/bff/langfuse/tool-call-trace.ts`, called from `lib/agent-api/telemetry.ts` |
| PostHog session link | `record_posthog_session` in `langfuse_trace_attributes.py`, bound in `agent_host/chat_run.py` `_drive`; the browser side is `getPosthogSessionId` in `apps/workspace/bff/analytics/posthog.ts` |
| Retention and erasure | `apps/workspace/workers/langfuse-traces.js` ([`deletion-pipeline.md`](../architecture/deletion-pipeline.md)) |
| Deployment | `deploy/pulumi/src/platform/langfuse.ts` ([`kubernetes.md`](../deployment/kubernetes.md) § Langfuse) |
