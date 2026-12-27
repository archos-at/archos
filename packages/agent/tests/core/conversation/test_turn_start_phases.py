from __future__ import annotations

import pytest
from langchain_core.messages import AIMessage

from agent.common.wire_v2 import UserMessage
from agent.core.models import ResearchAgentState


async def _shallow(state):
    return ResearchAgentState(messages=list(state.messages) + [AIMessage(content="Antwort.")])


@pytest.fixture
def phases():
    from nat.plugin_api import ContextState
    from nat.utils.reactive.subject import Subject

    state = ContextState.get()
    state.active_span_id_stack.set(["root"])
    state._event_stream.set(Subject())
    seen: list[str] = []
    state.event_stream.get().subscribe(
        lambda step: seen.append(step.payload.name) if step.payload.event_type.value == "FUNCTION_END" else None
    )
    yield seen
    state.active_span_id_stack.set(["root"])
    state._event_stream.set(Subject())


class TestTheTurnStartIsObservable:
    async def test_every_phase_before_the_graph_has_its_observation(self, workflow_harness, phases):
        await workflow_harness["turn"](
            UserMessage(conversation_id="c", message_id="m", text="Wie hoch ist ein Geländer?"), _shallow
        )

        for name in (
            "setup.project_context",
            "setup.session_registry",
            "setup.subject_document",
            "setup.shown_restricted_notes",
            "setup.answer_streaming",
            "admission.wait",
        ):
            assert name in phases, name
