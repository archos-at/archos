---
status: accepted
date: 2026-12-01
decision-makers: product owner (Matthias)
consulted: Grid engineering
informed: everyone who works on the chat agent, its wire or its evals
---

# Chat runs on one deepagents graph per conversation

## Context and Problem Statement

The chat agent was a hand-written loop (`ChatAgent`) inside a hand-written conversation
graph (`ConversationGraph`: answer, clarify, deep research), with a JSON answer envelope
the model wrote and code parsed while it streamed. Every turn rebuilt the request from a
trimmed history window, a turn-start decision model prefetched and pinned skills, and a
question to the person waited inside the turn. The person saw it: the first words came
late (a prefetch round and the envelope's JSON came first), a follow-up forgot what the
history window cut, a long task stopped at a rounds ceiling, a steer was spliced into a
request and lost from the history, and a question did not survive a reload.

The design and its build history are in
[`chat-on-deep-agents.md`](../design/chat-on-deep-agents.md).

## Decision Drivers

* First words sooner, a conversation remembered, long tasks finished, steering that
  lands, and questions that survive a reload.
* Use what deepagents and langchain already do (summarization, tool-call limits, retries,
  tool errors, interrupts, backends) instead of maintaining our own copies.
* Keep everything the person sees: the masthead, cards, citations, steering, durable
  questions, streaming.

## Considered Options

* Keep the hand-written loop and fix each symptom.
* One `create_deep_agent` graph per process, one checkpointed thread per conversation.

## Decision Outcome

Chosen option: one `create_deep_agent` graph, built once per process
(`core/deep/build.py`), answered through `core/deep/harness.DeepChatHarness`, with one
append-only thread per conversation (`<conversation>:deep`). It supersedes these parts of
earlier records:

* **ADR-0052, the escalation in the envelope.** The agent still decides its own depth, but
  by calling the `deep_research` tool with a brief and a plan, which the person approves,
  changes or declines through `interrupt()`. There is no `escalate_to_deep` field, no
  `[ESCALATE_TO_DEEP]` marker and no clarifier step; the answer has no envelope.
* **ADR-0066, the envelope that streams.** The answer is Markdown. An optional header
  between `---` lines (`topic:`, `verdict:`) is written first, so the masthead still arrives
  before the first word, and a card is a ```card fence. The kind is derived by code. The
  rest of ADR-0066 stands: live bodies are provisional and the verified frame settles them.

What the library does, it does: deepagents' summarization slot compacts the history
(on our trigger: reported prompt tokens, a cold cache at a turn start, a turn boundary);
langchain's `ToolCallLimitMiddleware`, `ToolErrorMiddleware` and `ModelRetryMiddleware`
bound, catch and retry. Ours is what no library does: the input-token budget with a
forced answer, the out-of-scope and switched-off-source refusals, the steer write hold,
grounding and citation settle, and the turn note and conversation head.

### Consequences

* Good, because a turn sends only its head update, note and question, and turn N+1's
  request starts with turn N's byte for byte, so the prompt cache carries the
  conversation.
* Good, because a question is the thread's state: the turn ends on it, and the person's
  next message resumes it after a reload.
* Good, because the legacy loop, its envelope parser, its decision model and its clarifier
  are gone (about 5,000 lines), and the background `researcher` job runs the same graph
  (`core/deep/job.DeepChatJob`).
* Bad, because the turn-start decision model's prefetch, pinned skill and reference reorder
  are gone with it; their effect on answer quality is visible only to the answer suite and
  the golden run on dev, which gate the deploy.
* Bad, because a conversation of the retired loop continues with its prose only
  (`core/deep/import_legacy.py`), not its tool results.
* Bad, because `AgentGroup.CLARIFIER` and an org's pinned clarifier model are no longer
  read; the group is left in place, unread, since it is stored.
* Neutral, because the stored wire names stay (`shallow_research_agent`,
  `shallow_research`, `chat_researcher`, `researcher`).

### Confirmation

`packages/agent/tests/core/deep/` runs the graph end to end: the build and the tool payload
(`test_deep_build_once.py`), the cross-turn prefix
(`deep_prompt/test_cross_turn_prefix_deep.py`), the refusals and limits
(`test_deep_disabled_sources.py`, `test_deep_tool_limits.py`, `test_deep_budget.py`),
steering (`test_steering_deep.py`), durable questions (`test_resume.py`) and the live
answer (`test_golden_turn_deep.py`). Nothing imports the retired modules; a reintroduced
one fails `scripts/check_doc_paths.py` only where a doc names it, so review is the other
gate.

## More Information

Revisit if a provider's native steering (OpenAI's Responses `response.steer`) becomes
reachable through OpenRouter: the steer transport is a named seam
(`common/steering.SteerTransport`).
