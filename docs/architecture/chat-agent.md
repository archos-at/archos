# The chat agent: how a turn runs, and the rules in full

The chat agent is one `create_deep_agent` graph (deepagents), built once per process in
`core/deep/build.py` and answered through `core/deep/harness.DeepChatHarness`, with one
checkpointed thread per conversation (ADR-0201). Paths below are relative to
`packages/agent/src/agent/`. The one-line form of each rule is in `core/AGENTS.md`; change
both together.

Two plugin entry points (`nat.plugins` in `packages/agent/pyproject.toml`): `core/register.py`
holds the chat agent's configuration (`research_agent`, instance `shallow_research_agent`) and
its loaders, and binds every tool declared for the chat (`ToolDeclaration.chat`, ADR-0205; adding one:
[how to add a tool](agent-tool-surface.md#how-to-add-a-tool)); `core/conversation_register.py` (`chat_deepresearcher_agent`) builds the graph at
boot and runs every turn through it. A background run with `output: chat` runs the same graph
through `core/deep/job.DeepChatJob`.

The persona is a member of the planning office, not a compliance checker.
Questions are about the work. Grounding is the project files, the office
archive, and the regulation corpus — whichever the question needs.

## The seams

**The graph is built once, at boot.** Tools are bound in full, sorted by name (NAT's function
groups iterate a set), every turn; the system prompt is one sentinel block the prompt
middleware replaces with the stamped static prompt (`prompts/chat_static_deep.md`) and, after it,
the office's instructions as a second block (below). What a turn
varies — the model override, the org's skills (ADR-0135), the conversation's drafts, the data
sources this conversation switched off, the tools out of the turn's scope — travels in
`ChatTurnContext.extras`, never in graph state. A switched-off source or an out-of-scope tool
does not narrow the binding: `ToolGuardMiddleware.aafter_model` answers the call with a
`ToolMessage` saying why, so the ToolNode never runs it, recorded as `status:refused:N`. Scope is
`common/tool_scope.scope_refusals`: a turn without a project cannot run `bim_model_query` /
`ifc_measure`; a turn in a project the BFF says holds no IFC (no DXF) cannot run them
(`dxf_measure`) either (`projectModels` on the turn context; unknown keeps them);
`drawing_measure` runs only where `projectModels.pdf` is true; `show_in_viewer` runs only where
the page declared it. `execute` gets one description at boot (`tools/execute/turn_scope.bind_to_code`)
declaring every script-callable tool in TypeScript; a run still cannot call an out-of-scope tool (`in_turn_scope`). So
the tool payload is byte-identical for every turn of an org and the prompt-cache key is the org,
the model and the static prompt (`common/prompt_caching.py`), with the conversation id as
`session_id`. The turn context's building law resolves on one day; a day the question names is
read through `project-base-get` with `asOf`.

**What the library does, it does.** A turn is bounded by its uncached input tokens (`RoundBudgetMiddleware`:
past `max_input_tokens_per_turn` the next call is forced to answer, tools still bound with
`tool_choice="none"`) and by langchain's `ToolCallLimitMiddleware` (`max_tool_calls_per_turn`,
exit `continue`: a call past it is answered with an error and the model answers from what it
has). The model sees both budgets as it spends them: the last result of each round of tool calls
ends with a `[turn budget: …]` line (`common/turn_budget.py`, appended by `ToolGuardMiddleware`),
stored with the result so the next request only extends the last; the citation extraction reads
the result without it. A tool that raises is an error `ToolMessage` through langchain's `ToolErrorMiddleware`
(`common/tool_errors.render_tool_error`), never a dead turn. A transient model error retries
through `ModelRetryMiddleware`. The history compacts through deepagents' summarization slot
(`core/deep/summarization.ChatSummarization`, below). There is no rounds ceiling, no per-round
width cap and no repeat-fetch cache: the append-only history already holds an earlier result.

**There is no deep research.** The chat agent answers every question in its own turn, within
the turn's budget; there is no handoff tool, no plan to approve and no research run (ADR-0201).
`status.action.deepResearch`, a stored turn's `deep_research_job_id` and a skill scoped to
`deep_researcher` are read as they were stored and produced by nothing.

**Confidence is a check of the answer's citations and its statements of law** (ADR-0139, ADR-0197),
run after the answer, never in front of it (ADR-0139's amendment of 2026-12-01).
The settle middleware (`core/deep/middleware/settle.py`) builds ONE `Evidence` snapshot at settle time
(`answer_check.evidence_for`) for every answer that drew on the turn (it looked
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
answers from memory (ADR-0197).

## The turn

Design and build history: [`chat-on-deep-agents.md`](../design/chat-on-deep-agents.md).

- **One thread per conversation, append-only.** The graph checkpoints on
  `<conversation>:deep`; a turn sends its head update, its turn note and its question
  (`middleware/prompt.prepare_turn`, before the graph runs), and the history the model sees is
  the checkpoint's, unpruned, so turn N+1's request starts with turn N's byte for byte
  (`test_cross_turn_prefix_deep.py`). The conversation head (`deep/head.head_messages`, ADR-0204)
  is written once per conversation, one part per category under the directory of its owner:
  `/skills/` and `/context/office/` (the office's folders and memory), `/context/project/` (facts,
  law, folders, decisions, memory), `/context/platform/` (lessons), `/context/conversation/`
  (reviews) and `/context/me/` (personal memory). Its one breakpoint follows the parts every
  conversation of the project shares; the parts that change more often come after it. A changed
  part travels as a `<context_update>` keyed by the part's id; a part that failed to load sends
  nothing. Personal notes are cut out of the stored head and its updates (`withdraw_personal`)
  once the conversation stops being the person's alone. A compaction folds the head and every
  update before its cut into one consolidated head in front of the summary, and neither the
  summarizer nor the offloaded history file reads them. There is no history window, no tool-result compaction and no
  „Bereits gelesen" digest: `core/deep/summarization.ChatSummarization` (the deepagents
  summarization slot) compacts instead, once the last call reported half the turn model's
  context window in prompt tokens (200k when the window is unknown), or at a turn start once
  the prompt cache has gone cold (5 min), keeping 30% of that threshold in messages and
  cutting only at a turn boundary. The window is the OpenRouter catalog's `context_length`
  for the turn's model (`common/model_vision.model_context_window`), read once per turn; the
  turn's trace carries `context_window`, `compact_at_tokens` and `compact_keep_tokens`. It summarizes on the turn's model with licensed
  expansion off (`licensed_text.licensed_expansion_off`), so a summary never holds a
  licensed passage, and appends a code-written ledger of the sources the cut-off part
  cited. The evicted history goes to `/conversation_history/`.
- **A conversation from before keeps its history.** On its first turn on this graph, a
  conversation that has only a thread of the retired loop is seeded once with its prose
  (`core/deep/import_legacy.py`: questions and answer text, no tool calls or results).
- **Per-turn inputs travel in the run context, never in graph state.** `ChatTurnContext`
  (`core/deep/context.py`) carries the turn's `ConversationState` and `extras` (the turn's
  `LLMProvider`, the disabled sources, the out-of-scope refusals, the asker's name, the
  conversation's drafts, the turn's skills and the stamped static prompt). A backend route
  reads it through `langgraph.runtime.get_runtime()`; there is no second per-turn binding.
  Graph state holds messages and plain values only (`test_deep_checkpoint_roundtrip.py`).
- **One backend instance, routed per turn** (`core/deep/backend.chat_backend`): `/drafts/`,
  `/skills/` and `/context/` (read-only) resolve through the run context;
  `/large_tool_results/` and `/conversation_history/` live in the conversation's scratch
  namespace of the draft store (`tools/documents/scratch.py`), erased with its tool data
  (`delete_conversation_tool_data`). Every `call_operation` and `ifc_*` structured result is
  kept whole at a scratch path, at any size, and `execute(data=[path])` stages it under
  `/workspace/in/`.
- **The prompt and tools are the cache.** The tools are name-sorted and bound in full; the
  system prompt is one sentinel block the prompt middleware replaces with the stamped static
  prompt. The build refuses a deepagents harness profile that would add a prompt suffix,
  tool overrides or middleware, and the profile it registers disables the general-purpose
  subagent (`test_deep_build_once.py`).
- **The office's instructions are the second block of the system message.** They are an added
  system prompt, not memory: `middleware/prompt.with_static_block` puts them after the static
  prompt as `<office_instructions>`, each block with its own cache breakpoint. The static block
  is the same bytes for every office; the office block is the same bytes for every conversation
  of that office. An office without instructions gets the static block alone. The system
  message is fixed per conversation: the first turn stamps the instructions on its turn note
  (`OFFICE_TAG`), and every later turn rebuilds the block from that stamp. When the office
  changes or removes its instructions, the next turn appends one `<context_update>` that says
  they replace the block, so the prefix keeps its bytes and the change still applies
  (`test_cross_turn_prefix_deep.py`). A request then carries four breakpoints (static, office,
  head, tail), which is the provider's limit: a fifth is refused
  (`prompt_caching.check_breakpoint_budget`).
- **A turn binds everything around one graph run** (`core/deep/harness.py`): the session
  registry for the turn, the turn, measurement and lane captures, the full-results capture
  of grounding, the licensed grounding capture (recalled from the checkpoint's messages, not
  only the question, so an earlier turn's licensed references expand again), the stable
  prompt prefix with the conversation as cache session. The cost
  tracker and the steer inbox are bound by the caller (`answer_turn`, agent-host). A resumed
  turn binds the same set (`test_deep_harness_resume.py`). The full results live in a turn
  ContextVar only, so a turn resumed in another process settles from the (possibly evicted)
  messages in the checkpoint.
- **A place a question carries is shown before the first call.** With a `focus_region` and
  `look` bound, `prepare_turn` runs the place's look after the static prompt's stamp, in the
  turn's own context so the trace keeps what the stamp records, and
  appends it after the question as a `look` call already answered (`tools/look/place_look.py`,
  `register.run_place_look`): the place outlined with its dimmed surroundings, its printed
  text and a locator of the whole page. The model answers in its first call instead of spending
  one on looking, and the look's step streams at once. The pair is stored like any tool round,
  so the next turn's prefix keeps it byte for byte.
- **The answer carries its places; it does not point them out in a round.** With a document
  open, the turn note asks the answer to name each spot as `:place[A]{page=… x=… y=… w=… h=…}`
  (a point without `w` and `h`) where its sentence names it (`core/prompt.answer_places_line`).
  Settle keeps each letter's first place as a lettered `answer` item on that document's look
  card (`tools/look/cards.place_answer_places`), so the letters stay with the message; the
  dialect leaves a letter with no place as plain text (`answer_dialect`, repair
  `place_unread`). A place lands on this turn's look of its page, else on the newest look of
  that page an earlier answer of the conversation kept, else on this turn's look of another
  page of its document, and takes the Fassung of the look it lands on: settle stamps each
  answer's looks, one per page with its Fassung, on the answer message
  (`response_metadata["answer_looks"]`, never sent to the model), so a follow-up that does
  not look again still letters the plan. A place without `doc=` is on the open document,
  matched by its id (the turn's `focus_document_id`) before its file name, so another document
  with the same file name never takes its place, else on the one document this turn looked at, and only with no document open on the one
  whose page an earlier turn looked at. Any other place lands nowhere, and the client shows
  its letter as plain text. A spot shown to the person who asked is named in the answer as
  `:place`; the pointer and frame of `presence` are for the others in the document, and an
  answer that wrote no `:place` keeps the spots it highlighted as lettered places
  (`shownSpotLetters`), so „im Plan markiert“ is never empty.
- **The agent keeps a to-do list for work with several parts.** `write_todos` is LangChain's
  `TodoListMiddleware` (`packages/agent/src/agent/core/deep/middleware/todos.py`), bound to every chat turn and job. Each
  call replaces the whole list and emits one `todos` step, so the person watches the items get
  done; the last list is stored with the answer, and an item left open says so there. The list
  is state of the conversation: when a summary has cut the call that wrote it, the open items are
  told to the model again. It is not a task (Aufgabe), which runs by itself and is made with
  `task-change`.
- **A question ends the turn.** `ask_user` calls `interrupt()`; the
  harness starts every turn with `resume.turn_input` (a reply resumes the open interrupt, a
  typed message closes it as `NOT_ANSWERED` and follows it) and ends a turn on an open
  interrupt with `pending_interaction` (outcome `awaiting_input`). There is no in-turn wait.
- **The answer is settled in the graph, judged after it.** Settle writes `answer_result`;
  the harness lifts it through `harness.ANSWER_LIFTS`, takes the terminal
  text from its `content`, and hands the claim judge's evidence to the post-answer
  `confidence` stage (`stages/confidence_check.hand_over_check`), held to the inline quote
  and law gates.

- **The answer is Markdown with an optional header.** Between `---` lines the model may write
  `topic:` and `verdict:` (`common/answer_markdown_stream.py` reads them first, so the masthead
  arrives before the first word, ADR-0066); a ```card fence holds one card. The kind is derived
  by code (`answer_markdown.derive_answer_kind`), never written by the model.
- **Steering lands in the next request.** `SteeringMiddleware` drains the steer inbox before
  each model call and appends each note as a `HumanMessage` tagged `steer`; `this_turn` and the
  answer language skip it. A write call of a round chosen before the note arrived is answered
  with `HELD_FOR_STEER` (`status:steered:N`).
- **A law named but not cited is cited once more.** When the final answer cites nothing yet names
  a law whose passage this turn read (`citations/uncited_law.law_named_but_uncited`),
  `CiteWhatWasReadMiddleware` (`core/deep/middleware/cite.py`) asks the model once, with the keys
  read, to write the answer again citing the passage (`turn.cite_again` span). Code never picks
  the passage itself: three § of one law were read, only the model knows which one it rests on.
- **An empty reply is asked for once more.** `EmptyReplyMiddleware`
  (`core/deep/middleware/empty_reply.py`) drops a reply with no text and no tool call and asks again,
  naming the tool whose arguments were not valid JSON (`turn.empty_reply` span). A second empty reply
  shows `NO_RESPONSE_TEXT`.
- **Passage ids go on from the conversation's own.** The registry behind `[S…]` lives 24 hours. A turn
  starts numbering after the highest id in the thread's tool results (`_number_after`, `harness.py`),
  so an old id never names a new passage.
- **A background chat run raises what broke it** (`DeepChatJob`, `raises_failures`), so the job is
  marked failed instead of storing the error sentence as its answer.

## Obligations

| When you | You must | What fails you |
|---|---|---|
| Add a per-turn value the deep graph reads | Put it in `ChatTurnContext.extras`, built by `core/deep/harness.py`, never in graph state | A checkpoint grows a pydantic type and restores it as a dict, or one conversation's value reaches another (`test_deep_checkpoint_roundtrip.py`, `test_turn_routes.py`) |
| Add middleware to the graph | Prefer a langchain or deepagents middleware; add ours in `core/deep/middleware/<name>.py` and keep `core/deep/stack.py`'s order (a hook's `after_model` runs in reverse list order) | A middleware lands twice, or a guard's answer is charged as a call that ran (`test_deep_build_once.py`, `test_deep_disabled_sources.py`) |
| Rename a config key, a graph node, or `PROFILE_AGENT_NAME` | Leave the wire names in [the names that stay](#the-names-that-stay) as they are | Nothing local. Stored turns re-render wrong, or a checkpoint stops resuming. A comment at each site names the reader |
| Add a field the reader sees | Put it on `answer_result` in the settle middleware and lift it through `harness.ANSWER_LIFTS` / `turn.response` | Silence. `research_truncated` was set, declared by the frontend, and reached nobody for months |
| Change what a turn of tool calls COSTS or RUNS | Use the library's bound where one fits (`ToolCallLimitMiddleware`, `ModelRetryMiddleware`, `ToolErrorMiddleware`) and keep ours to what none does: the input-token budget with a forced answer (`middleware/rounds.py`), and the refusals and the steer hold (`middleware/guards.py`). A withheld call is answered in `aafter_model` with a `ToolMessage`, so the ToolNode skips it and nothing runs; the round's charge and announcement (`rounds.aafter_model`, which runs after the guards') read only the calls no `ToolMessage` answered, and set the `executing_round` the tools' `retrieval_round_scope` reads. Each withheld kind leaves its own technical record — `status:refused:N`, `status:steered:N` — because a withheld call runs and announces nothing | A test through the compiled graph that asserts both the spend and the executed calls (`test_deep_disabled_sources.py`, `test_deep_budget.py`, `test_deep_tool_limits.py`, `test_steering_deep.py`) |
| Read `state.messages` for what THIS turn did (a lookup, a handed marker, a measurement) | Scope the scan with `answer_pipeline.this_turn` — everything after the last question (a steer, the head and the turn note are not questions). The thread is append-only, so the transcript carries every earlier turn's tool calls and results until summarization compacts it | Nothing local: a scan over the whole list still passes every single-turn test. In production a follow-up answered from the transcript against an empty registry ships the „nothing retrieved" refusal, and a `[[card:1]]` a tool handed out last turn shifts this turn's card numbering |
| Withhold a tool call the model asked for | Leave it on the AIMessage and answer it with a `ToolMessage` saying why. Never delete it from `tool_calls` | A provider rejects a tool result with no matching call, and an un-answered call too. The turn dies on the NEXT request, not on this one |
| Give a TOOL something about this turn through a `ContextVar` | Set it in a middleware's `awrap_tool_call`, around the handler (`ToolGuardMiddleware` sets the round stamp and the chat model). LangGraph runs each node in a task built with `copy_context()`, so a value set beside the model call is written to a copy that dies at the node boundary | Silence, and green unit tests. Only a test that goes through the compiled graph and reads the var inside a tool can fail on it (`test_deep_turn_context.py`) |
| Call something SYNCHRONOUS from a graph node or the harness | Send it through `asyncio.to_thread`, or move it to boot. The nodes are coroutines on the worker's one event loop, so a blocking read there stalls every other turn the worker is serving. The static prompt is the worked example: `middleware/prompt.stamp_static_prompt_for_turn` resolves it through the Langfuse-backed prompt store in a thread. The per-org LLM dials (overrides, efforts, BYOK, ZDR) are read through `common/request_llm_context.read_request_llm_context` | Nothing local — a test with the store disabled never blocks |
| Change anything that runs after the answer's prose settles | Change nothing but a corrected quotation: its inside (`quote_patch.splice`) and the unverified-quote marker the settled snapshot showed after it. A repair never adds, drops or renumbers a `[N]` and never retrieves (ADR-0067) | `test_settle_repair_pass.py` and the answer suite's signals: any `settled_replaced` is a regression |
| Add something a turn varies (a fact, a block, a per-tenant switch) to what the model reads | Put it in exactly one place: the turn note (`middleware/prompt.render_turn_note`, `NOTE_VALUES`: it changes per turn) or a `/context/` part (`deep/head.HEAD_PARTS`, under the directory of its owner: it holds for the conversation, written into the head once and updated as a `<context_update>`, ADR-0177, ADR-0204). Text people wrote (notes, folder descriptions) never goes into the system message. What an office sets as an instruction for every conversation is neither: it is the second block of the system message (`SYSTEM_VALUES`, `with_static_block`), fixed per conversation, with a change delivered as one `<context_update>`. Keep the system message to those two blocks, because a request already carries four cache breakpoints. The answer-language line is code's decision, appended by `with_answer_language`, the last text before the question. Never in `chat_static_deep.md`, whose bytes are the system prompt of every turn | `test_turn_note_deep.py`, `test_context_layout_deep.py` (each value once), `test_cross_turn_prefix_deep.py` (the prefix byte for byte) |
| Add a line to `chat_static_deep.md` | Pass the value test first: the agent cannot find it out where it matters (a tool result, a description, the turn context), no code enforces it, and its absence gives a wrong answer nothing catches. State it once, calmly, with its reason, as what to do, in a whole sentence (the owner's writing guide, which `<voice>` also asks of the answers). A tool's usage rule goes in the tool's description (ADR-0060). Put the line in the section that owns its topic, and when two rules can conflict, check the order in `<good_result>`. Write a method, never an example or a sample value, and write it in English: the only German is a token code reads (the German sources heading and status words). Stay within 5,000 tokens (characters / 4) and add the line to the record | `test_static_prompt_deep.py` (the budget, the sections in order, no example, no German outside code tokens, and an answer written as the form describes read by the parser); the line-by-line record is `docs/audit/prompt-value-audit-2026-12.md` |
| Edit `chat_static_deep.md`'s answer form | Keep the header between `---` lines first and its keys `topic` and `verdict` as written (`common/answer_markdown_stream.py` reads them before the prose, ADR-0066), and a card as one ```card fence. Keep the inline passage id, `[S` and a number, and no sources list the model writes: code numbers the ids and renders the list (`citations/passage_ids.py`, ADR-0208). Run the answer suite and `test_answer_markdown_stream.py`, then `task prompts:push` checks it and `-- --apply` publishes it (a one-way door: ask first) | `test_static_prompt_deep.py` reads an answer written as the form describes with the stream parser and verifies its ids to numbered source lines. For an answer the model writes, nothing: streaming fails open, and the header then shows as prose |
| Edit a table, status or directive rule in `chat_static_deep.md`'s `<formatting>` (rich blocks) | Keep the header names, status words and directive names in `apps/workspace/shared/components/MarkdownRenderer/table-shape.ts`, `status-marks.ts` and `directives.ts` in step, the dialect names in `cards/retired_cards.RETIRED_CARD_REPLACEMENTS`, and the block, marker and `:project` key lists in `common/answer_dialect.py` and `apps/workspace/bff/text/answer-directives.ts` | `packages/agent/tests/common/test_answer_dialect_parity.py` for the two lists; `test_static_prompt_deep.py` for the block names, markers, `:project` keys and status words the prompt teaches against `common/answer_dialect.py` and `status-marks.ts`; for a table's header names nothing: the table renders plain, a directive shows as its literal `:::` lines, and a block the server does not know is unwrapped |
| Change what the answer check is handed or asked, or how its level surfaces | Hand it the FINAL text and everything the turn registered, passages whole up to `EVIDENCE_BUDGET_CHARS` and workspace records within their share (`RECORDS_BUDGET_CHARS`), the turn context in its own field; keep the evidence inside the delimited data block and the system prompt's data instruction; keep records out of the `SourceRegistry`; keep what it judges to citations and uncited statements of law, and the level derived by code from the findings (`level_of`, ADR-0197); keep a failed check as no level, and say which failure it was (`claim_judge.Unavailable`, stored as `unavailable_reason` and scored `confidence-judge-unavailable-reason`): an unavailable rate nobody can split by cause cannot be fixed; judge the `Evidence` snapshot taken at settle time in the `confidence` stage, never live capture and never before the terminal frame unless `confidence_check_in_series` is on (S9: the judge in series cost every graded turn up to `JUDGE_TIMEOUT_S` before the reader could act). Run the AT golden run on dev before and after the deploy and put both summaries in the PR or its follow-up ([which run gates a change](../contributing/testing-and-verification.md#which-run-gates-a-change)): its confidence checks and cases A1 and A8 score what the grader decides. The live harness over `tests/fixtures/answer_check/stored_answers_2026-10.json` is optional, before a deploy | `packages/agent/tests/stages/test_claim_judge.py` (the injection probe, the budget, the binding, every failure, what it never judges, the level derived from the findings), `tests/stages/test_answer_check_pipeline.py` and `test_confidence_stage.py`; the grading itself only the golden run or the harness sees |

## The names that stay

The package keeps the product's former names; the agent is a member of the planning office. Everything below still says `research` or
`researcher`, and each one is a **wire name** — stored per turn, written into a
deployment, or hand-written by a skill author — so it moves only with a
migration and read-side aliases, never with a rename. A comment sits at each
site naming the reader that would break.

| Name | Where it is read | Site |
|---|---|---|
| `research_agent`, `chat_deepresearcher_agent` | the runtime's `_type` key in every `configs/*.yml` and every benchmark config | `register.py`, `conversation_register.py` |
| `shallow_research_agent` | the runtime's function *instance* name; the frontend persists it as `functionName` on every stored turn and the live-trace rules match the substring `shallow` | `configs/config_oib_openrouter.yml` |
| `shallow_research` | the graph's name and profiler span, and the `AgentGroup` id stored in `platform_models.agent_group` for every org that re-pointed this agent's model | `core/deep/build.py`, `common/model_overrides.py` |
| `chat_researcher` | `PROFILE_AGENT_NAME`, the profiler span the reasoning view labels by | `turn/admission.py` |
| `research_llm` | config key | `register.py` |
| `researcher` (skill scope) | `platform_skills.grid_agents` and every skill's frontmatter; stored and carried through an edit, read by nothing: the door answers every agent the same skills | `skills/resolver.py`, `register.py` |
| `researcher` (job agent type) | `AGENT_REGISTRY`, a schedule's stored `agent_type` | `apps/agent-host/src/agent_host/registry.py` |
| `researcher_conversation` | `nat.plugins` entry-point name, carried in the installed dist metadata | `pyproject.toml` |
| `LLMRole.RESEARCHER` | the semantic LLM role the chat model is read by | `common/llm_provider.py` |

The ADRs and the dated audits under `docs/` still say `researcher`,
`shallow_researcher` and `chat_researcher` in their prose. That is deliberate:
they are records of a decision at a date, not descriptions of the tree, and
rewriting one loses what it was for. Read a path in an ADR as the name of the
thing, not as a location.
