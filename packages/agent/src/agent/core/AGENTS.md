# The agent: `core`

The chat agent: one deepagents graph, one thread per conversation (`core/deep/`).

How a turn runs, and each rule in full: [`chat-agent.md`](../../../../../docs/architecture/chat-agent.md).

- Build at boot: the graph, its tools and its middleware are composed once in `deep/build.py`;
  a turn varies only through `ChatTurnContext.extras`, never through graph state. `test_deep_build_once.py`.
- Bind every tool, sorted by name, every turn; refuse a switched-off or out-of-scope call with a
  `ToolMessage` in `ToolGuardMiddleware.aafter_model`. `test_deep_disabled_sources.py`.
- Leave the wire names (`research_agent`, `shallow_research`, `chat_researcher`, `researcher`, …)
  alone: they are stored per turn. [The list](../../../../../docs/architecture/chat-agent.md#the-names-that-stay).
- Scope a scan of `state.messages` for this turn with `answer_pipeline.this_turn`.
- Answer a withheld tool call with a `ToolMessage`; never delete it from `tool_calls`.
- Set a `ContextVar` a tool reads in `awrap_tool_call`, around the handler. `test_deep_turn_context.py`.
- A value the model reads goes in the turn note (`prompt.NOTE_VALUES`), a `/context/` part under its owner (`head.HEAD_PARTS`,
  ADR-0203) or, office instructions only, the system message (`SYSTEM_VALUES`). `test_context_layout_deep.py`, `test_context_head_deep.py`.
- A line in `chat_static_deep.md` passes the value test and the 5,000-token budget. `test_static_prompt_deep.py`.
- Turn N+1's request starts with turn N's, byte for byte: the head, the note and the question are
  stored messages, and a changed head value travels as a `<context_update>`. `test_cross_turn_prefix_deep.py`.
- After the prose settles, change only a corrected quotation (ADR-0067). `test_settle_repair_pass.py`.
- A field the reader sees is lifted through `deep/harness.ANSWER_LIFTS`.

Before you change what a turn of tool calls costs or runs, the answer check or
`chat_static_deep.md`'s answer form, read their rows in
[`chat-agent.md`](../../../../../docs/architecture/chat-agent.md#obligations).
