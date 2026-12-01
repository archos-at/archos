# The chat agent: how a turn runs, and the rules in full

The agent that answers every chat turn is the package under `packages/agent/src/agent/agents/`
whose `AGENTS.md` links here (its name is a wire name, see the last section). Paths below
are relative to `packages/agent/src/agent/`, and a bare file name is in that package. The guide
holds the one-line form of each rule; change both together.

Two plugin entry points (`nat.plugins` in `packages/agent/pyproject.toml`): `register.py` for
the agent, `conversation_register.py` for the conversation graph that runs per turn and gives
it a checkpointer and one outgoing edge. `clarify.py` is a step of that graph, not an agent.

The persona is a member of the planning office, not a compliance checker.
Questions are about the work. Grounding is the project files, the office
archive, and the regulation corpus — whichever the question needs. A ruling
is one envelope `kind`, not the default. A second retrieval is a checkpoint
on the Herleitung: what it concluded, the tools it called, and the files
that fetch returned — not a mutated search caption.

## The seams

**The agent is built once, at boot.** The prompt is read, the graph compiled
and the boot tools bound in `register.py`; what a turn varies — model override,
the file verbs over the working directory and the org's skills (ADR-0135), the data sources this conversation switched off —
travels as a `TurnConfig` into `agent.run`. A switched-off source does NOT
narrow the binding, and neither does scope: every turn binds the same tools, sorted by
name (`turn_tools.sorted_by_name`, because NAT's function groups iterate a set and two
processes would otherwise send them in different orders), and a call the turn cannot
serve is refused at the `ToolNode` boundary with one sentence that says why. Scope is
`turn_tools.scope_refusals`: a turn without a project cannot run `ifc_query` /
`ifc_measure`; a turn in a project the BFF says holds no IFC (no DXF) cannot run them
(`dxf_measure`) either (`projectModels` on the turn context; unknown keeps them);
`drawing_measure` runs only where `projectModels.pdf` is true, which the BFF states for a
project that holds a PDF in an organization with the `drawing-measure` entitlement, and
unknown refuses it, as the tool itself does on the same fact (`common/turn_file_kinds`),
since a job's agent binds without this scope; `show_in_viewer` runs only where the page
declared it. The refusal travels as `TurnConfig.out_of_scope` and is answered like a
switched-off source, in both round nodes (`round_split._withheld_calls`), recorded as
`status:refused:N`. `execute` gets one description at boot (`turn_scope.describe_once`),
naming every callable tool the agent binds; a run still cannot call an out-of-scope
tool (`in_turn_scope`). So the tool payload is byte-identical for every turn of an org
and the prompt-cache key is the org, the model and the static prompt
(`common/prompt_caching.py`), with the conversation id as `session_id`. The RIS lookup offers `as_of`
(ADR-0171) on every turn; the `time-editions` switch that bound a second copy of
it went with ADR-0175. The turn context's building law resolves on one day (today, or a filing
day that has come); a day the question names is read through `project-base-get`
with `asOf`, which the static prompt names, never by resolving the turn twice. Anything you add that reads a file, compiles a
graph or builds an index belongs in the boot half.
`test_build_once.py`, beside the package's other tests, counts it.

**The agent decides its own depth** (ADR-0052). It emits `escalate_to_deep`
with a reason in its own envelope; `conversation.py` only routes on it. A label
decided before the answer can only withhold a capability the answer turned out
to need.

**Confidence is a check of the answer's citations and its statements of law** (ADR-0139, ADR-0197),
run after the answer, never in front of it (ADR-0139's amendment of 2026-12-01).
`finalize_answer` builds ONE `Evidence` snapshot at settle time
(`answer_check.pending_check`) for every answer that drew on the turn (it looked
something up, or registered a passage, a record, a measurement or a reading),
self-report or not; it calls no model. The harness hands it over
(`stages.confidence_check.hand_over_check`, with the inline ceiling) and the
post-answer stage `confidence` (`stages/confidence_check.py`, no flag, no stage
model) makes ONE model call (`common/claim_judge.py`, the org's follow-ups model,
temperature 0, bounded by `JUDGE_TIMEOUT_S`) on that snapshot: the question, the
final answer and everything the turn
registered (`answer_check.evidence_for`, `answer_check.turn_check`): the passages in full up to a budget,
this turn's workspace records and the turn context's profile, inventory and
`<building_law>` block (`common/workspace_records.py`, never the `SourceRegistry`;
the block is the records' statement of which edition binds), the measurements,
the readings, and which quotations the quote check found. The stage never reads
live capture: licensed passages are cleared at turn end. The evidence is
delimited data; an instruction inside it is ignored. The check judges two
things only (ADR-0197): a statement with `[N]` against passage N (contradicted,
or unbacked when the passage is silent), and a statement of what a regulation
requires, allows or forbids with no citation (unbacked, source `none`). What the
answer says about the person, the office or the project, memory, earlier turns,
general knowledge and reasoning are never findings: the grader is not shown
where they came from. Code keeps a finding only on a marker the answer wrote,
an uncited unbacked one only when it names a regulation, an uncited
contradiction only when it names its evidence (`claim_judge._settled`); the
grader returns no level, and `claim_judge.level_of` derives it (low with a
contradiction, medium with any finding, high with none). `confidence_check`
carries the findings and `sources_checked`. The level is held to gates, each a
`(ceiling, reason)` pair applied in order by one function (`markers.held_to`), the
first that lowers it naming the reason. Two are structural and settled inline
with the answer (`markers.inline_gates`, `ResearchAgentState.confidence_gates`),
never a word list: the
quote gate (a quotation no passage holds: medium under a verified citation, low
without) and the law gate (`law_unsettled`: an answer
citing building law the records do not settle is at most medium, ADR-0139's
amendment), or stating law without the records: a sentence that cites only web
pages and names law, or says a text binds while the gate may not bind
(`common/binding_claims.py`, its words in `configs/norms/*/claim_terms.yml`,
never in code, matched as whole tokens; when the gate may not bind, a sentence
that pairs a binding word with a negation word is the honest "which edition
binds is not recorded" and is left alone, though a negation does not save a
sentence that cites only web pages and names law, which `_reason` checks first;
every word there can flag a sentence, so a common word that states no law stays
out). The third is the check's own reading (`markers.OPEN_POINT_GATE`): the check
also reads the answer's confidence reason, when there is one, and lists the open
points the answer itself names that its main point depends on, and any one holds
the level at medium. The self-report sets no level and no ceiling. The stage's
one output (`ConfidenceStagePayload`: level, capped reason, version, check) is
the `confidence` stage frame and is stored on the message (`stages.confidence`);
the terminal frame carries `confidence_pending` and no level. The config flag
`confidence_check_in_series` (default off) awaits the same function before the
terminal frame and puts the same output on it, so a golden run can compare with
a run from before. No model, a timeout, an
error or an unreadable reply surfaces NO level, never a guessed one; a stage that
fails or never lands reads as unavailable. Do not put
rules back in front of the grader: five rounds of word lists, sentence classes
and aggregation each moved the errors to the other side (ADR-0139). Do not widen
what it judges either: a statement whose source the grader was not shown is not
unbacked, and grading every sentence put „Aussagen ohne Beleg" on correct
answers from memory (ADR-0197). Deep
research keeps rule 1, the answer-level floors.

## The deep harness (`chat_harness: legacy | deep | compare`)

`ChatDeepResearcherConfig.chat_harness` picks who answers. `legacy` (the default) is
everything above. `deep` and `compare` build one `create_deep_agent` graph at boot
(`core/deep/build.py`, design: [`chat-on-deep-agents.md`](../design/chat-on-deep-agents.md))
and wrap it with the legacy graph in `core/deep/pinning.PinnedHarness`:

- **One thread per conversation, append-only.** The deep graph checkpoints on
  `<conversation>:deep`; a turn sends only its question, and the history the model sees is
  the checkpoint's, unpruned. There is no history window, no tool-result compaction and no
  „Bereits gelesen" digest: `core/deep/summarization.ChatSummarization` (the deepagents
  summarization slot) compacts instead, at 70k reported prompt tokens of the last call, or
  at a turn start once the prompt cache has gone cold (5 min), keeping 30k tokens and
  cutting only at a turn boundary. It summarizes on the turn's model with licensed
  expansion off (`licensed_text.licensed_expansion_off`), so a summary never holds a
  licensed passage, and appends a code-written ledger of the sources the cut-off part
  cited. The evicted history goes to `/conversation_history/`.
- **Pinning is one-way.** A conversation with a `:deep` thread stays on deep. On `deep`, a
  conversation that has only a legacy thread is seeded once with its prose
  (`core/deep/import_legacy.py`: questions and answer text, no tool calls or results).
  On `compare`, a new conversation goes to one harness by a stable hash of its id and
  stays there, so exactly one harness runs any turn and nothing is proposed twice.
- **Per-turn inputs travel in the run context, never in graph state.** `ChatTurnContext`
  (`core/deep/context.py`) carries the turn's `ConversationState` and `extras` (the turn's
  `LLMProvider`, the disabled sources, the out-of-scope refusals, the asker's name). What a
  backend route or a tool reads, without a runtime, is the `DeepTurn` the harness binds in a
  ContextVar (`core/deep/runtime.py`): the conversation's drafts, the turn's skills, the
  memory files and the stamped static prompt. Graph state holds messages and plain values
  only (`test_deep_checkpoint_roundtrip.py`).
- **One backend instance, routed per turn** (`core/deep/backend.ChatBackend`): `/drafts/`,
  `/skills/` and `/memory/` (read-only) resolve through the bound `DeepTurn`;
  `/large_tool_results/` and `/conversation_history/` live in the conversation's scratch
  namespace of the draft store (`tools/documents/scratch.py`), erased with its tool data
  (`delete_conversation_tool_data`). A deep turn keeps every `workspace__call` and
  `ifc_*` structured result whole at a scratch path, at any size, and `execute(data=[path])`
  stages it under `/workspace/in/`; legacy turns keep their `r1..r20` references.
- **The prompt and tools are the cache.** The tools are name-sorted and bound in full; the
  system prompt is one sentinel block the prompt middleware replaces with the stamped static
  prompt. The build refuses a deepagents harness profile that would add a prompt suffix,
  tool overrides or middleware, and the profile it registers disables the general-purpose
  subagent (`test_deep_build_once.py`).
- **A turn binds everything around one graph run** (`core/deep/harness.py`): the session
  registry for the turn, the turn, measurement and lane captures, the full-results capture
  of grounding, the licensed grounding capture (recalled from the checkpoint's messages, not
  only the question, so an earlier turn's licensed references expand again), the stable
  prompt prefix with the conversation as cache session, and the `DeepTurn`. The cost
  tracker and the steer inbox are bound by the caller (`answer_turn`, agent-host). A resumed
  turn binds the same set (`test_deep_harness_resume.py`). The full results live in a turn
  ContextVar only, so a turn resumed in another process settles from the (possibly evicted)
  messages in the checkpoint.
- **A question ends the turn.** `ask_user` and `deep_research` call `interrupt()`; the
  harness starts every turn with `resume.turn_input` (a reply resumes the open interrupt, a
  typed message closes it as `NOT_ANSWERED` and follows it) and ends a turn on an open
  interrupt with `pending_interaction` (outcome `awaiting_input`). There is no in-turn wait.
- **The answer is settled in the graph, judged after it.** Settle writes `answer_result`;
  the harness lifts it through `conversation.ANSWER_LIFTS` like legacy, takes the terminal
  text from its `content`, and hands the claim judge's evidence to the post-answer
  `confidence` stage (`stages/confidence_check.hand_over_check`), held to the inline quote
  and law gates.

## Obligations

| When you | You must | What fails you |
|---|---|---|
| Add a per-turn value the deep graph reads | Put it in `ChatTurnContext.extras` (middleware) or `DeepTurn` (backend routes, tools), bound by `core/deep/harness.py`, never in graph state | A checkpoint grows a pydantic type and restores it as a dict, or one conversation's value reaches another (`test_deep_checkpoint_roundtrip.py`, `test_turn_routes.py`) |
| Add middleware to the deep graph | Add it in its slice's `core/deep/middleware/<name>.py` and keep `core/deep/stack.py`'s order; a deepagents default is replaced by taking its `.name` | A middleware lands after the skills slot or twice (`test_deep_build_once.py`) |
| Rename a config key, a graph node, or `PROFILE_AGENT_NAME` | Leave the wire names in [the names that stay](#the-names-that-stay) as they are | Nothing local. Stored turns re-render wrong, or a checkpoint stops resuming. A comment at each site names the reader |
| Add a field the reader sees | Put it on the chat agent's state and lift it through `conversation.ANSWER_LIFTS` / `turn.response` | Silence. `research_truncated` was set, declared by the frontend, and reached nobody for months |
| Change what a round of tool calls COSTS or RUNS | Derive it once and read it in both nodes. The agent node decides what to charge, the tools node what to execute, and they see the same calls at different `retrieval_round` values (`_announced_round` / `_executing_retrieval_round` — off by one, on purpose). The budget is ONE per round, whatever the round asked for, so what the two nodes must agree on is which calls are WITHHELD, not how many there are. THREE guards sit on that seam: the duplicate-fetch guard (a fetch whose signature already ran this turn, answered with that fetch's own earlier result — or, for a same-batch duplicate of a fetch that FAILED, with the notice that says so and invites the retry), the switched-off data source (`disabled_source_notice`, answered with one sentence) and the tool out of the turn's scope (`TurnConfig.out_of_scope`, answered with its reason), one guard and the per-round WIDTH cap (`max_calls_per_round`, default 12: the calls past it are answered with „not run this round, ask again next round"). All three withhold without running and without being announced; the round they empty still costs its one. Each leaves its own technical record — `status:repeat:N`, `status:refused:N`, `status:width:N` — because a withheld call runs nothing and announces nothing, so without one it is invisible. A fourth hold sits in the tools node alone, because it is about WHEN, not WHAT: a steering note that arrived after the model chose the round holds back its WRITE calls (`common/steering.WRITE_TOOL_BASENAMES`), answered with `HELD_FOR_STEER`, recorded as `status:steered:N`. A write is never a fetch, so the stamp is derived before it and the charge is unchanged. The note itself is spliced into the model REQUEST at the index it arrived at (`steering.with_steering`), never into `state.messages`, where it would be a turn boundary to `this_turn`. The stamp the tools node sets is derived from the calls that SURVIVED the guards (`_split_round(...).ran`), never from the raw AIMessage: a round whose fetches were all withheld announced nothing, and reading the message would file the surviving `emit_card` under the previous round's search. Two derivations eventually announce a search nothing ran, or run one nothing paid for. The pure half of that derivation — `repeat_fetches`, `signatures_of`, `failed_call_ids`, `ran_signatures`, `assistant_checkpoint` — lives in `common/retrieval_rounds.py`, because deep research runs the same guard; what stays here is what reads a chat turn's state and answers a withheld call in the chat agent's own words | Nothing local, and nothing in a unit test of either half. Only a test through the compiled graph that asserts both the spend and the executed calls (`test_repeat_fetch_guard.py`, `test_repeat_returns_result.py`, `test_disabled_sources.py`, `test_budget_by_rounds.py`, `test_steering_turn.py`) |
| Read `state.messages` for what THIS turn did (a lookup, a handed marker, a measurement) | Scope the scan with `answer_pipeline.this_turn` — everything after the last `HumanMessage`. The transcript carries the PREVIOUS turn's tool calls and results too (`conversation._answer_update` writes the whole turn back, so a follow-up answers from them without a fetch), pruned to prose in batches of `history.PRUNE_BATCH_TURNS` turns, so a request can carry the results of up to four earlier turns (ADR-0177) | Nothing local: a scan over the whole list still passes every single-turn test. In production a follow-up answered from the transcript against an empty registry ships the „nothing retrieved" refusal, and a `[[card:1]]` a tool handed out last turn shifts this turn's card numbering |
| Withhold a tool call the model asked for | Leave it on the AIMessage and answer it with a `ToolMessage` saying why. Never delete it from `tool_calls` | A provider rejects a tool result with no matching call, and an un-answered call too. The turn dies on the NEXT request, not on this one |
| Give a TOOL something about this turn through a `ContextVar` | Set it in `_tools_node`, around the `ToolNode` call, never beside the LLM call in the agent node. LangGraph runs each node in a task built with `copy_context()`, so a value set in the agent node is written to a copy that dies at the node boundary — parallel tool calls, being children of the tools node, do inherit it | Silence, and green unit tests. Every Trace-Lanes hit shipped with no round stamp for a release and the Herleitung hung both fetches on the first checkpoint. Only a test that goes through the compiled graph and reads the var inside a tool can fail on it. The prefetch node is the one other place: it calls `_tools_node` itself, so a var its fetches must see is set around that call. A tool that must tell the decision's prefetch from the model's own first search cannot use the round index (a turn with nothing prefetched numbers the model's first search 0 too); the marker that did this (`prefetch_scope`) went with the requery switch it served, measured 3.4 s slower (`docs/audit/turn-latency-measured-2026-09.md` §3.5) |
| Call something SYNCHRONOUS from a graph node | Send it through `asyncio.to_thread`, or move it to boot. The nodes are coroutines on the worker's one event loop, so a blocking read there stalls every other turn the worker is serving, not only this one. The system prompt is the worked example: `render_turn_prompt` resolves the static half through the Langfuse-backed prompt store, which is a bounded HTTP call on the first render of a TTL window. The per-org LLM dials (overrides, efforts, BYOK, ZDR) are read through `common/request_llm_context.read_request_llm_context`, never by calling their getters | Nothing local — a test with the store disabled never blocks. `test_prompt_render_off_the_loop.py` asserts the thread the render ran on |
| Change anything that runs after the answer's prose settles | Change nothing but a corrected quotation: its inside (`quote_patch.splice`) and the unverified-quote marker the settled snapshot showed after it, which goes with the correction. A repair never adds, drops or renumbers a `[N]` and never retrieves (ADR-0067) | `test_agent.py::TestChatRepairPass` (the model's text outside the quote is byte-identical, no second call or search) and the answer suite's signals: a run whose patch landed ("quote patch corrected N of M", N > 0) reports `settled_patched`, and any `settled_replaced` is a regression |
| Add something a turn varies (a fact, a block, a per-tenant switch) to what the model reads | Put it in the turn template (`prompts/*.j2`), the turn context, and name the value in exactly one of `context_layout.TURN_VALUES` (it changes per turn: the note right before the newest question) or `CONVERSATION_VALUES` (it holds for the project: the head after the system prompt, ADR-0177). Both are request-only. The one line after `</turn_context>`, the answer language, is code's decision and appended by `prompt.with_answer_language`: it must be the last text before the question. Never in `chat_static.md`, whose bytes are the system prompt of every turn | `test_turn_context_message.py` (the system prompt byte-identical across two different turns, the context's place, nothing stored), `test_context_layout.py` (a value in neither set, the head byte-identical across turns) and `test_static_prompt_split.py` (`{%` in the static file) |
| Add a line to `chat_static.md` | Pass the value test first: the agent cannot find it out where it matters (a tool result, a description, the turn context), no code enforces it, and its absence gives a wrong answer nothing catches. State it once, calmly, with its reason. Stay within 5,000 tokens (characters / 4) | `test_static_prompt_split.py::TestByteIdentity::test_the_static_prompt_stays_within_its_budget`; the line-by-line record is `docs/audit/prompt-value-audit-2026-10.md` |
| Edit `chat_static.md`'s envelope examples or its field-order sentence | Keep `kind` and the masthead fields before `answer`, then `cards` (ADR-0066; `common/answer_prose_stream.py` reads them in that order). Run the answer suite and `test_answer_prose_stream.py`, then `task prompts:push` checks it and `-- --apply` publishes it (a one-way door: ask first) | Nothing: streaming fails open and the masthead just arrives late |
| Edit a table, status or directive rule in `chat_static.md`'s `<formatting>` (RICH BLOCKS) | Keep the header names, status words and directive names in `apps/workspace/shared/components/MarkdownRenderer/table-shape.ts`, `status-marks.ts` and `directives.ts` in step, the dialect names in `cards/retired_cards.RETIRED_CARD_REPLACEMENTS`, and the block, marker and `:project` key lists in `common/answer_dialect.py` and `apps/workspace/bff/text/answer-directives.ts` | `packages/agent/tests/common/test_answer_dialect_parity.py` for the two lists; otherwise nothing: the table renders plain, a directive shows as its literal `:::` lines, and a block the server does not know is unwrapped |
| Change what the answer check is handed or asked, or how its level surfaces | Hand it the FINAL text and everything the turn registered, passages whole up to `EVIDENCE_BUDGET_CHARS` and workspace records within their share (`RECORDS_BUDGET_CHARS`), the turn context in its own field; keep the evidence inside the delimited data block and the system prompt's data instruction; keep records out of the `SourceRegistry`; keep what it judges to citations and uncited statements of law, and the level derived by code from the findings (`level_of`, ADR-0197); keep a failed check as no level, and say which failure it was (`claim_judge.Unavailable`, stored as `unavailable_reason` and scored `confidence-judge-unavailable-reason`): an unavailable rate nobody can split by cause cannot be fixed; judge the `Evidence` snapshot taken at settle time in the `confidence` stage, never live capture and never before the terminal frame unless `confidence_check_in_series` is on (S9: the judge in series cost every graded turn up to `JUDGE_TIMEOUT_S` before the reader could act). Run the AT golden run on dev before and after the deploy and put both summaries in the PR or its follow-up ([which run gates a change](../contributing/testing-and-verification.md#which-run-gates-a-change)): its confidence checks and cases A1 and A8 score what the grader decides. The live harness over `tests/fixtures/answer_check/stored_answers_2026-10.json` is optional, before a deploy | `packages/agent/tests/stages/test_claim_judge.py` (the injection probe, the budget, the binding, every failure, what it never judges, the level derived from the findings), `tests/stages/test_answer_check_pipeline.py` and `test_confidence_stage.py`; the grading itself only the golden run or the harness sees |
| Change what the clarify step is given | Edit `ClarifierSettings` on `chat_deepresearcher_agent`, and leave `AgentGroup.CLARIFIER` alone: an org's model choice is stored against it | An org's pinned clarifier model silently stops applying |

## The names that stay

The package keeps the product's former name and the class is `ChatAgent`; the agent is a
member of the planning office. Everything below still says `research` or
`researcher`, and each one is a **wire name** — stored per turn, written into a
deployment, or hand-written by a skill author — so it moves only with a
migration and read-side aliases, never with a rename. A comment sits at each
site naming the reader that would break.

| Name | Where it is read | Site |
|---|---|---|
| `research_agent`, `research_workflow`, `chat_deepresearcher_agent` | the runtime's `_type` key in every `configs/*.yml` and every benchmark config | `register.py`, `conversation_register.py` |
| `shallow_research_agent` | the runtime's function *instance* name; the frontend persists it as `functionName` on every stored turn and the live-trace rules match the substring `shallow` | `configs/config_oib_openrouter.yml` |
| `shallow_research` | graph node and `AgentGroup` id, stored in `platform_models.agent_group` for every org that re-pointed this agent's model | `conversation.py`, `common/model_overrides.py` |
| `chat_researcher` | `PROFILE_AGENT_NAME`, the profiler span the reasoning view labels by | `turn/admission.py` |
| `research_llm` | config key. `researcher_llm` is deep research's own role field and cannot be reused | `register.py` |
| `researcher` (skill scope) | `platform_skills.grid_agents` and every skill's frontmatter; both resolvers IGNORE a name they do not know, so a rename without a migration serves chat-scoped skills to deep research in silence | `skills/resolver.py`, `register.py` |
| `researcher` (job agent type) | `AGENT_REGISTRY`, a schedule's stored `agent_type` | `apps/agent-host/src/agent_host/registry.py` |
| `researcher_conversation` | `nat.plugins` entry-point name, carried in the installed dist metadata | `pyproject.toml` |
| `LLMRole.RESEARCHER` | a semantic LLM role shared with deep research | `common/llm_provider.py` |

The ADRs and the dated audits under `docs/` still say `researcher`,
`shallow_researcher` and `chat_researcher` in their prose. That is deliberate:
they are records of a decision at a date, not descriptions of the tree, and
rewriting one loses what it was for. Read a path in an ADR as the name of the
thing, not as a location.
