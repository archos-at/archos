# Plan: move the chat agent onto one `create_deep_agent` graph

I read AGENTS.md, the three scoped guides, chat-agent.md, agent-package.md and ADR-0052/0066/0069/0135/0164/0177. I also read the deepagents 0.7.32 sources and the wire code in agent-host and the BFF. This plan covers the widened scope: the outer ConversationGraph, clarify/ask_user, decisions, reference fit, steering and the answer check. Paths are relative to `packages/agent/src/agent/` unless they say otherwise. This is a plan only; no files were written.

## 0. What deepagents 0.7.32 forces on the design

These are facts in the installed source, and the design depends on each one.

1. **Backend factories are gone.** `deepagents/middleware/filesystem.py:1980` raises if the backend is a callable, so the backend must be an instance at build time. Our per-conversation `DraftBackend` (`tools/documents/tools.py:174`) and the per-turn skills backend therefore need a **turn-routed backend**: one instance at boot whose methods dispatch through a ContextVar the harness binds per turn. This is the same pattern as `cards/registry.py`.
2. **Where our middleware lands in the stack** (`graph.py`, the stack is assembled in the last ~150 lines):
   - Base: `FilesystemMiddleware` → `SubAgentMiddleware` → `_ParentNotifier` → `Summarization` → `PatchToolCalls`.
   - **Our middleware goes here.**
   - Tail: `Skills` → Anthropic caching (a no-op for our OpenRouter clients, `_prompt_caching.py`) → `Memory` → HITL → `UnsupportedContent`.
   - Consequences:
     - A middleware with the same `.name` replaces the default in place. `DocumentFilesystem` already reports the name `FilesystemMiddleware` (`tools/documents/filesystem.py:179`).
     - Our new middleware is **outer** to Skills and Memory. It cannot see the skills or memory text it would need to mark for caching, so the cache-marking subclasses must take the Skills and Memory slots by name.
3. **`write_todos` is not in the default stack.** We add `TodosMiddleware` (`core/deep/middleware/todos.py`), LangChain's `TodoListMiddleware` with our tool text, no system-prompt suffix and a `todos` step for the person.
4. **A general-purpose subagent is added automatically.** Disable it with `GeneralPurposeSubagentProfile(enabled=False)` through `register_harness_profile`.
5. **Harness profiles are chosen from the boot model's provider and id** (`profiles/harness/harness_profiles.py:1319`). A matching profile can append a prompt suffix or extra middleware. We need a test that the assembled system prompt is ours, byte for byte.
6. **Summarization defaults without a model profile are 170k tokens and keep 6 messages** (`summarization.py:279`). Our OpenRouter `ChatOpenAI` has no profile, so we set the trigger ourselves. The `summarizer=` argument takes a callable, which lets the turn's model or org policy do the summarizing.
7. **Messages are a `DeltaChannel`**, and `_messages_delta_reducer` deduplicates by id. Replacing the final AIMessage with its settled text by id works.
8. **The Memory default puts `memory_contents` into graph state**, so it would be checkpointed (`memory.py:330`). Memory includes restricted personal notes, so our subclass must read memory from the run context, never from state.

## 1. Contract inventory and disposition

Each row says what happens to the item: KEEP (stays as is), MW (moves into a deepagents middleware), TOOL (becomes a tool), DEL (goes away), HARNESS (stays in the per-turn harness).

### A. The outer layer: ConversationGraph and its satellites

| Piece | Where | Disposition | Reason and replacement |
|---|---|---|---|
| `ConversationGraph` (graph shallow_research → clarifier → deep_research) | `core/conversation.py:257-475` | **DEL** | One deep-agent graph per thread replaces it. A thin `DeepChatHarness.stream(state, thread_id)` implements the existing `AnsweringAgent` protocol (`turn/admission.py:51`), so `answer_turn` and `conversation_register` barely change. Wrap the run in `profiled_span("shallow_research")` so the profiler span name, a wire name, survives. |
| `_should_escalate`, `_clarifier_node`, `_deep_research_node`, `_commission_run`, `_run_deep_inline` | `conversation.py:281-463` | **TOOL (subagent)** | A `deep-research` `CompiledSubAgent` reached through `task`. Its runnable is a small graph: gate → `commission_research_run` (`turn/commission.py`) → on refusal `no_project` or `unreachable`, the inline deep-research graph as today. It writes `run_id`, `run_message_id`, `routing_decision="deep"`, `escalation_reason` and `deep_research_declined` into the parent state through the task tool's `Command` update. |
| `DEEP_RESEARCH_UNAVAILABLE_NOTE`, `CONFINED_DEEP_RESEARCH_NOTE`, `PLAN_CANCELLED_MESSAGE`, `LEGACY_ESCALATION_REASON` | `conversation.py:51-94`, `_finalize_answer` at `:164` | **TOOL result** | The subagent's gate returns them as the task result and the model answers around them. The post-hoc splice of a note onto the answer goes away. |
| `ANSWER_LIFTS`, `_answer_update`, `compact_tool_results` | `conversation.py:99-155` | **HARNESS** (lifts) / **DEL** (compaction) | The lifts become one function over the finished deep state. They keep feeding `turn/response.build_result:51` unchanged. Compaction goes: history is append-only. |
| `history_window` / `max_history_tokens=40000` | `conversation.py:264,278`, `core/history.py:156-240` | **DEL** | Replaced by summarization middleware (see section 2). Keep `prune_tool_results` only for the one-time import of legacy threads (slice S8), then delete it. |
| `already_read_digest`, `_merged_digest` | `conversation.py:96,477-488` | **DEL** | The append-only history says what was read. |
| `append_context_message` | `conversation.py:515` | **KEEP** | Retarget it to `deep_graph.aupdate_state(thread)`. |
| `CONVERSATION_SCOPED_FIELDS` / `TURN_SCOPED_FIELDS` | `conversation.py:96-97` | **DEL** | Graph state holds only messages and the middleware's private fields. Everything per turn moves into the LangGraph run `context` (`context_schema=ChatTurnContext`), which is never checkpointed. |
| `conversation_register.py` (setup gather, admission, live prose, `_finished`, stages) | `core/conversation_register.py:209-520` | **KEEP, edit** | `_build_agent` at `:209` picks the harness with `chat_harness`. `_turn_state` at `:223` is unchanged; the harness converts it to `ChatTurnContext`. The `answer_streaming` toggle is kept. |
| `clarify.py`, `clarify_dialog.py`, `clarify_plan.py`, `clarify_prompts.py`, `ClarifierSettings` | `core/clarify*.py` (~680 lines) | **DEL** | Questions become `ask_user` calls the model makes. The plan becomes `write_todos` plus an HITL interrupt on `task(subagent_type="deep-research")`, with approve, edit or reject. `plan_documents` moves to deep research's own source router, which already routes sources. **Wire-name note:** `AgentGroup.CLARIFIER` and orgs' pinned clarifier models stop applying. Record that in an ADR. Do not rename the group; leave it unread. |
| `ask_user.py` | `core/ask_user.py` (253) | **TOOL, kept; mechanism changes** | The tool calls LangGraph `interrupt({question, options})` instead of the NAT human prompt. The harness bridges the interrupt to the existing `InteractionRequest` wire (section 3). Keep the one-question-per-turn guard. Keep `_FALL_BACK_TO_ASSUMPTION` for a headless turn. |
| `decisions.py` (decide.turn), `plan_decisions.py`, `reference_fit.py`; in `register.py`: `_turn_facts`, `_decide_turn`, `_apply_decisions`, `_turn_prefetch`, `_fit_references`, `record_reference_decision` | `core/decisions.py` (396), `plan_decisions.py` (65), `reference_fit.py` (107), `core/register.py:247-470` | **DEL** | Prefetch, the pinned skill, card shapes and the reference reorder go. They are replaced by progressive skill disclosure (`SkillsMiddleware`), tool descriptions (ADR-0060) and `project_lookup`'s own ranking. Keep `_warm_question` (`register.py:406`): it warms the embedding cache without a model call. Delete `scripts/decision_eval*.py`. `common/decisions.py` stays: knowledge, cross-project and feedback code use it. |
| `turn_steering.py` and `steering.with_steering` splicing | `core/turn_steering.py` (73), `common/steering.py:131` | **MW** | Opinion: append the steer into the thread, as suggested. `SteeringMiddleware.abefore_model` drains the `SteerInbox` and returns a `HumanMessage` tagged `additional_kwargs={"steer_id":…}`, and emits `steer_applied`. `this_turn` (`answer_pipeline.py:150`) and `question_language` skip steer-tagged messages, so the turn boundary and the answer language still come from the question. The write hold stays: in `awrap_tool_call`, write calls of a round chosen before the steer arrived get `HELD_FOR_STEER` (`WRITE_TOOL_BASENAMES`, `common/steering.py:21`). |
| `answer_check.py` plus `claim_judge.py` (in series, `JUDGE_TIMEOUT_S = 12.0` at `common/claim_judge.py:30`) | `core/answer_check.py:64-151`, `agent.py:489` | **Post-turn stage**, not a tool | A tool the agent calls would be self-grading and could be skipped. Run it as a post-answer stage `confidence_check` beside `follow_ups` (`stages/runner.py:102`), delivered with `deliver_stage_frame`. The deterministic gates stay inline in finalize and set a ceiling and capped reason: the quote gate `markers._quote_cap`, `law_unsettled`, and the answer's own ceiling. The level appears when the stage lands. ADR-0139 forbids a guessed level, so the terminal frame has none (the wire change is in slice S9). Until S9 ships, keep the judge in series behind the flag so the golden runs compare like with like. |

### B. The answering agent and its seams

| Contract | Where | Disposition | Replacement |
|---|---|---|---|
| `ChatAgent` graph (prefetch → agent ⇄ tools) | `core/agent.py:148-501` | **DEL** | `create_deep_agent`, built once at boot. |
| Prefetch node (~12k tokens of hits) | `agent.py:407-440` | **DEL** | Nothing replaces it. |
| Turn prompt render: system, conversation head, turn note | `core/prompt.py:260-310`, `context_layout.py`, `prompts/system.j2` | **MW** | `StaticPromptMiddleware` puts the stamped static block in place of a sentinel system block, keeping `stamp_static_prompt_for_turn` (`prompt.py:94`) and `begin_stable_prefix`. The `CONVERSATION_VALUES` move into memory files. `TurnNoteMiddleware` inserts the `TURN_VALUES` note plus `with_answer_language` before the newest question, request-only, as ADR-0177 requires. |
| Answer envelope (`answer_json`, kind/topic/…), partial-JSON stream reader, DSML salvage, JSON-mode fallback | `common/answer_prose_stream.py` (319), `common/envelope_parsing.py` (244), `common/envelope_schema.py` (182), `core/envelope_call.py` (69), `core/dsml.py` (119), `cards/envelope.py` (214), `chat_static.md:75-116` | **DEL** | Markdown with optional front matter (section 3). |
| Envelope models and gates (`AnswerMeta`, `gate_answer_meta`) | `common/answer_envelope.py`, `common/envelope_gates.py` | **KEEP** | They validate the front matter instead. `escalate_to_deep`, `escalation_reason` and `cards` leave `AnswerMeta`. |
| Live prose stream (ADR-0066): token callback, settle at close, `stream_replace`, cards live, retraction | `turn/answer_stream.py:1-244`, `core/live_answer.py` | **HARNESS** | The harness reads `stream_mode="messages"` from the root namespace only and feeds a `MarkdownAnswerStream` (front matter → masthead, prose deltas, card fences → `CardBody`, sources section). `settle` still runs through `asyncio.to_thread`. A chunk with tool calls after prose still retracts. `LiveAnswer`, behind the `Live` protocol, is kept; the callback injection (`streaming_call`) is deleted. |
| Final pipeline: verify citations, quote patch (ADR-0067), sanitize, dialect, gates, looks, quote stamps | `core/answer_pipeline.py:363-497` | **MW** | Deterministic verification stays on the final message. `AnswerSettleMiddleware.aafter_agent` runs it on the last tool-less AIMessage, replaces that message by id with the settled text (front matter and fences stripped, citations renumbered), and writes a private `answer_result` dict for the lifts. It is a no-op on a run handoff. The ADR-0067 invariant is unchanged and pinned by a port of `TestChatRepairPass`. |
| Per-round charge, rounds ceiling, input-token cutoff, forced synthesis | `round_charge.py:61`, `turn_binding.py:60`, `agent.py:307` | **MW** | `RoundBudgetMiddleware`:<br>- `aafter_model` charges the round (`emit_retrieval`, `record_round_announcement`) and computes **one** `RoundPlan` (ran or withheld ids, executing round) into private state. That is the "derive once, read in both nodes" obligation.<br>- `abefore_model` decides the cutoff.<br>- `awrap_model_call` adds the synthesis anchor (rewritten for Markdown) and sets `tool_choice="none"` with tools still bound, so the tool-payload cache shard holds. Fallback: an empty tool list. |
| Withhold guards (duplicate fetch, disabled source, width cap) and the `status:repeat/refused/width/steered:N` records | `round_split.py` (222), `agent.py:332-358` | **MW** | `ToolGuardMiddleware.awrap_tool_call` reads the `RoundPlan` and answers withheld calls with a `ToolMessage`, never deleting them from `tool_calls`. The pure half stays in `common/retrieval_rounds.py`. |
| ContextVars that tools read (`retrieval_round_scope`, `chat_model_scope`, `report_collections_read`) | `agent.py:338-339` | **MW** | Set inside `awrap_tool_call` around the handler: the "set it in the tools node" rule, now in middleware form. |
| Citation and source capture, `admit_tool_results`, measurement capture, trace-lane strip | `agent.py:340-379`, `source_capture.py`, `knowledge/restricted_use.py:242` | **MW** | `GroundingMiddleware.awrap_tool_call`, inner to the guards. It sees the full result **before** FilesystemMiddleware's eviction, which is outermost. `GroundingHit`, `render_grounding_block` (`common/grounding_block.py:57,127`), `_entry_from_hit` (`citations/extraction.py:107`) and `citations/text_parsers.py` are KEEP. |
| SourceRegistry, turn capture, measurement and lane capture, `open_grounding_capture` (ADR-0164), stable prefix, prompt link | `agent.py:456-477` | **HARNESS** | Bound around `astream` exactly as today. |
| Licensed text: references in the transcript, expansion in `llm_factory` | `common/llm_factory.py:176`, `common/licensed_text.py:243` | **KEEP** | Expansion stays in the model class contract, so every create_agent call gets it. The new risk is the summarizer (section 6). |
| Prompt caching: `prepare_request`, cache key, breakpoints, `strip_block_breakpoints` | `llm_factory.py:106`, `common/prompt_caching.py` | **KEEP** | Breakpoints are placed by: the static `SystemMessage` block (`cached_system_message`), `ArchosSkillsMiddleware` (named `SkillsMiddleware`: the catalog as its own cache-marked block) and `ArchosMemoryMiddleware` (named `MemoryMiddleware`: a cache-marked block, read from the run context). `prepare_request` stays in the path and keeps the cache key on the static prefix (`_cacheable_prefix`). |
| Tool scoping per turn: `tools_in_scope`, `describe_for_turn` | `core/turn_tools.py`, `tools/execute/turn_scope.py`, `register.py:421` | **DEL** | Tools are constant and sorted. `ifc_*`, `dxf_measure`, `drawing_measure` and client tools are always bound and refuse at call time (they already do, through `common/turn_file_kinds`). The `execute` description becomes static. |
| Data refs `r1..r20` | `tools/execute/tool_data.py` (256) | **DEL** | Offloaded through FilesystemMiddleware to `/large_tool_results/` on a per-conversation scratch store. `execute` stages files from those paths into `in/`. `workspace__*` (`tools/workspace/register.py:138`) returns full JSON. |
| Cost tracking and budget refusal | `turn/admission.py:77-115`, `common/cost_tracking.py:555` | **KEEP** | Callbacks reach create_agent, the summarizer and subagent calls. `BudgetExceededError` keeps surfacing at `answer_turn`. `common/budget_guard.py` is deep research's and is untouched. |
| Card registry and proposals (ADR-0105) | `cards/registry.py`, `tools/proposals_client.py:86` | **KEEP** | Tools still push cards. The front matter's `work.proposed` is cross-checked with `filed_proposal_ids(turn)` as now. |
| Skills (ADR-0135): activation on `read_file`, `skills_activated`/`hidden`, `skill.activated` step | `skills/runtime.py`, `skills/backend.py` | **KEEP, simplify** | `pinned_block` and `record_applied` go with decide.turn. The catalog renders through the real `SkillsMiddleware` slot, no longer through `catalog_block` into the turn context. |
| Checkpoint state and serde | `core/models/conversation.py`, `common/__init__.py:181` | **Changed** | Graph state: messages plus plain dicts, ints and strings only. Pydantic types (`AvailableDocument`, `FocusRegion`, `TurnTrigger`, `AppliedSteer`) live in `ChatTurnContext`, never in state. A test asserts the serde round trip (section 6). |
| Langfuse | `observability/*` | **KEEP, with edits** | Trace `chat-turn` (its output is the answer text; judges read it). The span `shallow_research` is preserved by the wrapper. `PROFILE_AGENT_NAME="chat_researcher"` stays. Scores stay: the look and dropped-citation scores, `confidence-judge-unavailable-reason`, `file-tools-used`. Edits: `turn_outcome._answer_kind` (`:112`) and `langfuse_scores.work_report_scores` (`:445`) read the **derived** kind. Trace metadata `skills_pinned`, `precedent_p`, `reference_prefetch` and the `decide.*` generations go; update `docs/observability/langfuse.md`. Add `summarized` and `offloaded_results` metadata. |
| Post-answer stages (follow-ups, memory reflection) | `stages/*`, gated on `routing_decision` | **KEEP** | `routing_decision` is derived as today (`observed_routing`). |
| Wire golden fixture | `tests/fixtures/wire_v2/golden_turn.jsonl` | **KEEP** | Add `golden_turn_deep.jsonl`. The platform golden run on dev gates the flip. |

## 2. Target design

**One graph, built once at boot, one thread per conversation.** `core/deep/build.py: build_deep_chat(config, builder)` runs from `chat_deepresearcher_agent` when `chat_harness` is `deep` or `compare`. It reuses `_load_tools` from `core/register.py` on the `shallow_research_agent` function's config, read with `builder.get_function_config`.

```
create_deep_agent(
  model = provider.get(LLMRole.RESEARCHER),        # boot model; turn override in middleware
  tools = sorted(chat tools, key=name),            # constant; no per-turn scoping
  system_prompt = SystemMessage([sentinel block]), # replaced per turn by StaticPromptMiddleware
  subagents = [deep_research_compiled_subagent],   # CompiledSubAgent "deep-research"
  skills = None,                                   # skills slot taken by ArchosSkillsMiddleware (name match)
  memory = ["/memory/office.md", "/memory/project.md", "/memory/me.md"],  # slot taken by ArchosMemoryMiddleware
  backend = ChatBackend,                           # CompositeBackend, routes below
  permissions = [deny write /skills/**, /memory/**; deny read outside mounts],
  interrupt_on = {"task": InterruptOnConfig(allowed_decisions=["approve","edit","reject"])},  # plan approval
  context_schema = ChatTurnContext,                # per-turn inputs, never checkpointed
  checkpointer = FencedCheckpointer(get_checkpointer(checkpoint_db)),
  name = "shallow_research",
  middleware = [ ...ordered list below... ],
)
```

The harness profile sets `general_purpose_subagent.enabled=False`. A test asserts no profile suffix or extra middleware for every model an org may select.

### Middleware order

Overrides by name land in the deepagents slots; the rest is in our section, outer to inner:

1. `DocumentFilesystem` (slot `FilesystemMiddleware`). Tools: ls, read_file, glob, grep, write_file, edit_file; no stock `execute`. Set `tool_token_limit_before_evict=12_000` so a bounded search result never evicts and workspace JSON or IFC dumps do.
2. `SubAgentMiddleware` (deepagents).
3. `SummarizationMiddleware` (ours, by name): `trigger=("tokens", 0.75 × org model context, capped at 150k)`, `keep=("tokens", 30_000)`. `summarizer` is a callable that resolves the turn's research model through the seam in `common/openrouter.py` and runs with licensed expansion **off** (section 6). Evicted history goes to `/conversation_history/`.
4. `PatchToolCallsMiddleware` (deepagents).
5. Ours, in this order:
   - `TurnStartMiddleware`: `abefore_agent` resets the per-turn private fields (rounds, `RoundPlan`, `fetch_results`, `run_id`, `answer_result`).
   - `ModelRetryMiddleware`: transient errors, as deep research has it.
   - `TurnModelMiddleware`: swaps `request.model` for the turn's `LLMProvider` (`read_request_llm_context`) and sets `parallel_tool_calls=True`.
   - `StaticPromptMiddleware`.
   - `TurnNoteMiddleware`.
   - `TodoListMiddleware`.
   - `SteeringMiddleware`.
   - `RoundBudgetMiddleware`.
   - `HandoffMiddleware`: on `task` it emits `emit_escalation(description)`; on a refusal-gated subagent it does nothing; `abefore_model` jumps to end once `run_id` is set.
   - `ToolGuardMiddleware`.
   - `GroundingMiddleware`.
   - `ToolErrorMiddleware`: `render_tool_error` as a ToolMessage.
   - `AnswerSettleMiddleware`: `aafter_agent`.
6. `ArchosSkillsMiddleware` (slot `SkillsMiddleware`): sources `/skills/office/`, our `SKILLS_PROMPT`.
7. Anthropic caching (deepagents no-op).
8. `ArchosMemoryMiddleware` (slot `MemoryMiddleware`).
9. HITL (generated from `interrupt_on`).
10. `UnsupportedContent`.

### Backend (`ChatBackend`)

`CompositeBackend(default=EstateBackend or _NoEstate, routes=…)`, with these routes:

- `/drafts/` → `TurnDraftRoute`: resolves the conversation's `DraftBackend` from a ContextVar. With no conversation, it refuses with the existing `NO_DRAFTS` message.
- `/skills/` → `TurnSkillsRoute`: the turn's `SkillRuntime.backend`.
- `/memory/` → a read-only route rendered from `ChatTurnContext`:
  - `office.md`: org instructions, platform lessons, per-tenant switches.
  - `project.md`: profile and project memory, jurisdiction and parcel notes, the bounded inventory.
  - `me.md`: personal memory.
- `/large_tool_results/` and `/conversation_history/` → a `StoreBackend` namespace `("conversation", id, "scratch")`. It is erased with the conversation, like `delete_conversation_tool_data`. The read tools reach it with an estate bound too: a path the composite routes never goes to the estate ([agent-filesystem.md](../architecture/agent-filesystem.md#6-herleitung-and-wire)), and a read there is no step in the Herleitung.

`artifacts_root` must not be `/drafts/`, because today's `composite_backend` (`filesystem.py:141`) would put offloads into drafts the person sees.

Not `StateBackend`: files in graph state would be checkpointed and grow every checkpoint.

### Subagent and prompt

**`deep-research` subagent.** Its runnable is `gate → commission_research_run → inline fallback`. The gate checks `deep_research_allowed`, `confined` and `deep_research_declined` from the context and returns the matching note as the result. HITL on `task` carries the plan:
- approve: commission.
- edit: the person's text replaces the description.
- reject: a ToolMessage saying "declined, answer directly" and `deep_research_declined=True`.

**System prompt (`core/prompts/chat_static.md`).**
- Keep: `<role>`, `<good_answer>`, `<legal_method>`, `<voice>`, `<formatting>` (the RICH BLOCKS dialect; its parity tests stay), `<rules>`.
- Replace `<answer_envelope>` and its examples (`:75-116`) with a short `<answer_form>`: Markdown, optional front matter with its fields, `card` fences, the References section. Use two Markdown examples.
- Delete the KINDS teaching. Escalation becomes one sentence: "call `task` with `deep-research`".
- Stay within the 5,000-token budget (`test_static_prompt_split.py`).

### Per-turn entry

`DeepChatHarness.stream(state, thread_id)`:

1. Bind the registries (registry, captures, licensed grounding capture, stable prefix, prompt link, the draft/skills/memory route vars, `SteerInbox`).
2. Build `ChatTurnContext` from the `ConversationState`.
3. Run `graph.astream({"messages":[HumanMessage(q)]}, config={thread_id: f"{thread}:deep", callbacks:[ToolStepCallback()]}, context=ctx, stream_mode=["custom","messages","updates"], subgraphs=True)`.
4. Relay custom bodies, feed root-namespace message chunks to `MarkdownAnswerStream`, and bridge interrupts (section 3).
5. Yield a `ConversationState` assembled from the final values and `answer_result`.

**Harness pinning.** The harness is pinned per conversation: the `:deep` thread exists → deep; the legacy thread exists → legacy, or import after S8; neither → the config default. `compare` builds both, so dev can A/B on new conversations.

## 3. Answer format, interrupts, and what the BFF and frontend need

### The answer

The answer is plain Markdown, optionally headed by YAML front matter:

```
---
topic, context, verdict{value,subject,reference}, summary, callout{kind,text,title,detail},
takeaways[{text,detail}], work{done,proposed,blocked,next}, confidence{level,reason}, skills[...]
---
<Markdown with [N] and the directives, ```card {json}``` fences where a card stands, References section>
```

The front matter streams first. That keeps ADR-0066's rule that nothing above the reading point moves, at zero extra model calls. A tool call for the masthead would cost a round on every answer.

### Where each envelope field comes from now

The wire shape does not change:

| Field | New producer |
|---|---|
| `answer_meta` (masthead live and in the terminal) | Parsed front matter, gated by `envelope_gates` |
| `answer_meta.kind` | **Derived by code**, never written by the model: handoff (run commissioned) > work (`work` present) > ruling (`verdict`) > direct (no retrieval, no masthead) > walkthrough |
| Cards | A closed `card` fence becomes `validate_model_card` → `CardBody` (or `card_refused`) plus a `[[card:N]]` in the text, after the tool-pushed cards (`LiveAnswer.place`) |
| Confidence | `TurnResult.answer_confidence` and `confidence_check` as today; after S9 they arrive in a stage frame |
| Escalation | `task` → `TurnResult.run` and `routing_decision="deep"`; `escalation_reason` from the task description |

Readers of the derived kind: `turn_outcome.py:112`, `langfuse_scores.py:445`, `_lookup_found_nothing`, `card_suppression`.

**Frontend and BFF for plain Markdown: no change in shape** (`turn-fold.ts`, `answer-meta-cards.ts`, `agent-answer-metadata.ts` and agent-host `chat_turn.py:301` all keep working). In the same PR as the wire/frontend slice:
- Status keys and i18n for `write_todos`, `task` and offload reads, plus a `ToolStep.mount` value `"results"`, which regenerates `wire-v2.generated.ts`.
- `MarkdownRenderer` strips a leading front matter defensively.
- Update the builtin `SKILL.md` texts that name `answer_json` or the `callout` field, then run `sync-platform-skills` (`bff/skills/platform-skills.ts`).
- New dev fixtures (`app/dev/_fixtures/v2-scenarios.ts`, `stream-frames.ts`).
- Update `scripts/loop_eval_socket.py`.

### Interrupts

`ask_user` (a tool calling `interrupt`) and plan approval (HITL on `task`) both suspend the graph. The work comes in two phases.

**Phase A (S6, no wire change).** The harness sees `__interrupt__` and turns the payload into the existing `InteractionRequestValue`: text, or a choice with options. Plan approval uses approve, change and cancel options plus the todos rendered. The harness waits through the current NAT human-prompt path into agent-host `ChatTurn.ask` (`apps/agent-host/src/agent_host/chat_turn.py:231`, with deadline pause and `HITL_RESPONSE_TIMEOUT_SECONDS`), then resumes with `Command(resume=…)` in the same turn. An expired interaction ends as today (`RUN_ERROR interaction_expired`), but the checkpoint keeps the interrupt.

**Phase B (S10, wire change, durable interrupts).**
- Add `RunFinishedBody.outcome="awaiting_input"` and `TurnResult.pending_interaction: InteractionRequestValue`.
- agent-host `chat_socket.on_interaction_response` (`:272`): when no turn is running, start a **resume turn** (`Command(resume)`) instead of the `HITL_ANSWER` relay. Edit `conversation_bus.py` to match.
- BFF `turns/turn-fold.ts` and `conversations/agent-answer-metadata.ts`: persist the open question on the assistant message.
- UI `use-websocket-chat.ts:583` and the answer controller: render an open question on a finished turn and send the reply as `interaction_response` with the stored turn id.
- A plain `user_message` that arrives while an interrupt is pending resumes with that text.
- As built (S10): the turn ends `awaiting_input` at the interrupt; there is no in-turn wait for the deep harness. An open interrupt is the thread's state, and the person's next message resumes it: a button reply (`interaction_response`, run by agent-host as a reply turn carrying `core/deep/resume.Reply`) with that value; a typed `user_message` with `NOT_ANSWERED`, the message then following the closed call (`FollowUpAfterUnansweredMiddleware`), so the model decides. The harness takes its input from `core/deep/resume.turn_input` and its open question from `awaiting_input`. The `HITL_ANSWER` relay is gone.

## 4. Build slices

Each slice is a separate worktree with its own venv (`UV_LINK_MODE=copy uv sync --group dev`). New code lives under `core/deep/` so file overlap stays small. Everything sits behind `chat_harness: legacy|deep|compare` on `ChatDeepResearcherConfig`, default `legacy`, except **S7 (the wire/frontend change)** and S9/S10.

| Slice | Files | Tests | Acceptance |
|---|---|---|---|
| **S0 Parity harness** (first, small, unblocks everyone) | `tests/core/deep/conftest.py`: scripted `GenericFakeChatModel`, a fake `deep-research`, both harnesses parametrized; `core/deep/context.py` (`ChatTurnContext`) | `test_harness_parity.py` (skeleton) | The same scripted turn runs through legacy and deep and yields comparable `TurnResult`s. |
| **S1 Graph, build, harness entry** | `core/deep/build.py`, `core/deep/harness.py`, `conversation_register.py:209` (flag), `core/deep/backend.py` (turn routes, scratch store) | `test_deep_build_once.py` (graph compiled once, tools constant and sorted, system prompt byte-identical across turns and models, no harness-profile suffix); `test_turn_routes.py` (drafts or skills of conversation A never visible in B); `test_deep_checkpoint_roundtrip.py` (every state value restores to its type; no pydantic types in state) | A dev turn answers through `deep`; `test_build_once.py` equivalent passes. |
| **S2 Rounds, guards, ContextVars** | `core/deep/middleware/rounds.py`, `guards.py` | Port through the compiled graph: `test_repeat_fetch_guard`, `test_repeat_returns_result`, `test_disabled_sources`, `test_budget_by_rounds`, `test_chat_model_reaches_tools`, `test_trace_lanes_off_context` | Spend and executed calls match legacy for the same script; status technical records identical. |
| **S3 Grounding, licensed text, settle** | `middleware/grounding.py`, `middleware/settle.py`, `common/answer_markdown.py` (front matter + fence parser, replaces `_extract`) | Ports: `test_citation_pipeline_contract`, `test_licensed_seam`, `test_licensed_recall`, `TestChatRepairPass`, `test_quote_patch*`, `test_answer_pipeline_directives/dialect/markdown_blocks`, `test_ledger`. New: `test_evicted_result_citations.py` (an evicted search result still verifies `[N]`) | Settled text, sources, quote stamps and gates are identical to legacy on the same prose. |
| **S4 Live streaming** | `turn/answer_stream.py` (a messages-mode relay beside the callback relay), `common/answer_markdown_stream.py` | Ports `test_answer_stream`, `test_streaming`, `test_settle_streamed`, `test_settled_replaced`, `test_live_answer_card`; adds `golden_turn_deep.jsonl` | Body order: front matter → masthead before the first prose word; retraction on tool chunks; one `STATE_SNAPSHOT`. |
| **S5 Prompt, memory, skills, caching** | `core/prompts/chat_static.md` (deep variant first: `chat_static_deep.md`), `middleware/prompt.py` (static + turn note), `core/deep/head.py`, `skills/runtime.py` (subclasses) | `test_static_prompt_split` (budget), `test_context_layout` successor (each value in note or memory exactly once), `test_cross_turn_prefix` rewritten (cache key stable, breakpoints present, follow-up new chars ≤ legacy), `test_turn_context_message`, `test_register_skills` | The prefix measure holds or improves; `task prompts:push` check passes. Publishing with `-- --apply` is a one-way door: ask first. |
| **S6 Outer layer: deep research, ask_user, steering** | `core/deep/handoff.py` (CompiledSubAgent, gate, HITL mapping), `core/ask_user.py` (interrupt), `middleware/steering.py`, interrupt bridge in `harness.py` | Ports `test_deep_research_gate`, `test_plan_rejection`, `test_confined_turn`, `test_ask_user`, `test_steering_turn`. New: `test_resume_no_duplicate_writes.py` (parallel `propose_file_change` + `ask_user`: resume files one proposal); `test_steer_turn_boundary.py` | Handoff produces `outcome=handed_off` with `run`; a declined plan answers directly; a steered write is held. |
| **S7 WIRE/FRONTEND** (not behind the flag; additive) | `common/status_keys.py`, `common/tool_calls.py`, `common/wire_v2.py` (mount `results`), generated vocab, `apps/workspace` i18n, `MarkdownRenderer` front-matter strip, dev fixtures, builtin `SKILL.md` + `sync-platform-skills` | `test_vocabularies_generated`, `task workspace:types`, `test_answer_dialect_parity`, frontend specs | Legacy turns render as before; deep turns show todo, task and results steps. Attach a screenshot to the PR. |
| **S8 Legacy-thread import and offload** | `core/deep/import_legacy.py` (seed `:deep` from the legacy thread's prose-pruned messages), `tools/execute/run.py` (stage `/large_tool_results/` paths), `tools/workspace/register.py` (full JSON) | `test_checkpoint_migration` successor; `test_execute_offload_inputs.py` | A legacy conversation continues on deep with its history. |
| **S9 Judge off the critical path** (own flag) | `stages/confidence_check.py`, `stages/spec.py`, `StageValue.stage` + `"confidence"`, BFF stage persistence, UI pending badge | `test_claim_judge`, `test_answer_check_pipeline` (moved), stage delivery test | Time to terminal drops by the judge time; no guessed level. |
| **S10 Durable interrupts** (wire) | As listed in section 3, Phase B | agent-host socket tests, `turn-fold` specs | Answering after reload resumes the question. |

**Parallelism.** S0 first. Then S1–S5 in parallel; they share only `core/deep/build.py`, so each slice adds its middleware through one `middleware_stack()` list in its own module. S7 runs in parallel from the start. S6 needs S1. S8 needs S1 and S3. S9 and S10 come after the parity runs.

**Flip gate.** `task be:eval:answer-suite` and the AT platform golden run on dev, before and after, both with `--set harness=deep`, with both summaries in the PR. These are the AGENTS.md obligations for a change to what shapes an answer.

## 5. What to delete after the flip

| Area | Lines |
|---|---|
| `core/agent.py` | 501 |
| `core/conversation.py` | 524 |
| `register.py` decision and scoping half | ~300 |
| `decisions.py` | 396 |
| `plan_decisions.py` | 65 |
| `reference_fit.py` | 107 |
| `clarify*.py` | ~680 |
| `round_split.py`, `round_charge.py`, `turn_binding.py`, `turn_steering.py`, `turn_tools.py` | ~495 |
| `history.py` (after the import window) | 240 |
| `envelope_call.py` | 69 |
| `dsml.py` | 119 |
| `card_suppression.py` (absorbed) | 72 |
| `answer_prose_stream.py` | 319 |
| `envelope_parsing.py` | 244 |
| `envelope_schema.py` | 182 |
| `cards/envelope.py` (fence parser ~80 replaces it) | 214 |
| `context_layout.py` + `prompts/system.j2` (replaced by note template) | ~237 |
| Prompt-render half of `prompt.py` | ~180 |
| `markers.py` escalation half | ~50 |
| `tools/execute/tool_data.py` | 256 |
| `tools/execute/turn_scope.py` | ~40 |
| Callback half of `turn/answer_stream.py` | ~150 |
| `source_capture.py` (moved) | 97 |
| **Production total** | **~5,500** |

New code is about 1,800 lines, so the net is about **−3.7k**.

Tests: about 4.1k lines for prefetch, decisions, reference fit, plan decisions, DSML, envelope call, prose stream, envelope, history, already-read, context layout, turn context and cross-turn prefix, plus `scripts/decision_eval*.py` (1,160). Ported graph tests move rather than vanish.

Docs: rewrite `docs/architecture/chat-agent.md` (seams, obligations rows); edit `agent-package.md` (live answer, cards row) and `docs/observability/langfuse.md` (`decide.*`, prefetch metadata). Write a new ADR that supersedes the escalation-in-envelope parts of ADR-0052 and ADR-0066, and the "rejected" deepagents option of ADR-0177.

## 6. Risks and how each is tested

1. **Citations lost to eviction or summarization.** Capture happens inner to eviction. Tests: `test_evicted_result_citations.py`; a summarized-history turn citing a passage from turn 1 still verifies through the persisted session registry; a replayed turn keeps citations (`text_parsers`).
2. **Licensed text leaking into stores.**
   - The summarizer runs with expansion off, references stay tokens, and any reply passes `capped_result`.
   - Offload files hold references only.
   - Memory never enters state.
   - Test: a `test_licensed_seam` extension scans the checkpoint blobs, the scratch store, `/conversation_history/` and the Langfuse payloads after a licensed turn that summarizes and offloads; none may contain the passage's text.
3. **Proposals duplicated on resume**, because an interrupt re-runs the tools node. Langchain's per-call tool tasks should keep completed siblings' writes, but this needs proof. `test_resume_no_duplicate_writes.py` checks it; fallback: `ToolGuard` runs `ask_user` alone in its round.
4. **Budget.** Rounds, input-token cutoff, width and cost refusals are ported through the compiled graph (`test_budget_by_rounds`). The summarizer and subagent calls are billed to the turn: a cost-tracker test checks that prompt tokens include them. The input-token cutoff reads the same tracker.
5. **Prompt cache regression on OpenRouter.**
   - Breakpoints sit in system, skills and memory blocks; `prepare_request` stays in the path.
   - `test_cross_turn_prefix` successor asserts the key is stable and each follow-up sends no more new characters than legacy.
   - In production, watch `chat_cross_turn_cache_carry` and the ledger's `cache_write_tokens`.
   - `tool_choice="none"` on forced synthesis keeps the tool shard.
6. **The harness profile or model override changing the prompt.** The build test asserts the exact system prompt for each org-selectable model, and that `TurnModelMiddleware` routes the call to the turn model (`test_chat_model_reaches_tools` port).
7. **Checkpoint compatibility.** The separate `:deep` thread plus the S8 import; `test_deep_checkpoint_roundtrip.py`; the fenced checkpointer is unchanged.
8. **Steering as a stored message breaking the turn boundary or the answer language.** `test_steer_turn_boundary.py` and a `question_language` test with a steer in English after a German question.
9. **Answer quality without prefetch, pinned skills or the reference reorder.** Only the answer suite and the AT golden run see it. Cases A1 and A8 score what the grader decides; the flip waits on both runs. `compare` mode supports side-by-side checks on dev.
10. **A weak model writing broken front matter or card fences.** The parser fails open: no masthead, and the fence is shown as code and recorded (score `answer-frontmatter-unparsed`). A `card_refused` frame keeps the placeholder logic.

### Critical files for implementation
- /home/user/archos/packages/agent/src/agent/core/conversation_register.py
- /home/user/archos/packages/agent/src/agent/core/agent.py
- /home/user/archos/packages/agent/src/agent/core/answer_pipeline.py
- /home/user/archos/packages/agent/src/agent/turn/answer_stream.py
- /home/user/archos/packages/agent/src/agent/agents/deep_researcher/factory.py
- /home/user/archos/packages/agent/src/agent/tools/documents/filesystem.py
- /home/user/archos/apps/agent-host/src/agent_host/chat_turn.py

## 7. Decisions taken after the plan (binding for the build)

- **No phases.** Every slice, including S7 (wire and frontend), S8 (legacy import), S9 (judge off the critical path) and S10 (durable interrupts), is built now, in parallel, and ships in one PR. The `chat_harness: legacy|deep|compare` flag exists only so dev can compare both before `deep` becomes the default.
- **Steering** is mid-run input from the person, not a guidance note. Native steering exists only in OpenAI's Responses API over WebSocket for the GPT-6 family (`response.steer`; the server finishes the current output item, ends the response as `steered` and continues). OpenRouter exposes the Responses API only as stateless HTTP, so native steering is unreachable through it. Build harness steering as the baseline for every provider: `SteeringMiddleware` drains the steer inbox before each model call and appends each steer as a user message tagged `steer_id`, and writes stay held while a steer is unread. Leave a named transport seam for a direct OpenAI GPT-6 route; do not build that route.
- **Prompt caching is provider-agnostic through OpenRouter:** sorted, constant tools; the cache key and `session_id` per conversation; `cache_control` breakpoints on the static prefix and the last message. A separate branch (`fix/stable-prompt-prefix`) builds these in `common/prompt_caching.py` and `core/register.py`. Do not reimplement them; the integration takes that branch.
- **Interface contract:** new code lives under `packages/agent/src/agent/core/deep/`. `context.py` defines `ChatTurnContext` (it holds the turn's `ConversationState` as `turn`; add fields in `extras` or in your own module, never in graph state). `stack.py` fixes the middleware order. Each slice fills only its own `middleware/<name>.py` and returns its list from `middleware(build)`. `build.py`, `harness.py` and `backend.py` belong to slice S1.
