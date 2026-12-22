# The agent: `packages/agent/src/agent`

Stateless per turn; one deepagents graph, composed once at boot (`core/deep/`).

- In a second worktree, build its own venv (`UV_LINK_MODE=copy uv sync --group dev`): otherwise the other workspace packages are imported from the first checkout and the tests pass on code you did not change.
- Per-turn state lives in a `ContextVar` registry bound per turn, as `cards/registry.py` does. Module-level state may hold nothing of a tenant or a turn.
- A pydantic type in `ConversationState` is listed in `_build_checkpointer_serde` (`common/__init__.py`), or a checkpoint restores it as a dict.
- A tool that answers in the grounding grammar registers with `citations/text_parsers.py`, or a replayed turn loses its citations.
- A new `FileStatus` value needs a branch in every reader in the BFF; no test covers those.
- A measurement is not a source: it travels `tools/bim/measurement_sources.py`, never the `SourceRegistry`. Every BIM number keeps its provenance.
- Scope a scan of `state.messages` to this turn with `answer_pipeline.this_turn`. Answer a withheld tool call with a `ToolMessage`; never delete it from `tool_calls`.
- Set a `ContextVar` a tool reads in `awrap_tool_call`, around the handler.
- Old tool and stage names (`research_agent`, `shallow_research`, `chat_researcher`, …) are stored with past turns: leave them.
- A tool that acts for a person forwards the BFF's signed envelope (`SignedEnvelope.headers()`); it never builds one or falls back to `x-user-id`. A write the person did not make is a proposal they accept (ADR-0105).
- A tool's usage rule goes in its description, not the prompt (ADR-0060). A changed BIM or drawing operation also updates the `ifc-spatial-reasoning` or `reading-drawings` skill in Platform → Skills: they live in the database and no test reads them.
- Memory: reflection never writes organization scope, a finding about the person goes to personal memory or is dropped, and a temporary conversation keeps nothing. Run `task be:eval:memory-shelves` before and after a change to its prompt.
- Before and after a change to what shapes an answer, run the golden run on dev (`platform-knowledge-golden-run`) and put both summaries in the pull request.
