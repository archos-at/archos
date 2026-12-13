from __future__ import annotations

from typing import Any

import ormsgpack
from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_harness
from langchain_core.messages import AIMessage
from langchain_core.messages import BaseMessage
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.checkpoint.serde.jsonplus import EXT_PYDANTIC_V2
from pydantic import BaseModel

from agent.common import _build_checkpointer_serde
from agent.common.focus_region import FocusRegion
from agent.core.deep.harness import thread_config
from agent.knowledge import AvailableDocument


def _no_pydantic(value: Any, path: str = "state") -> list[str]:
    if isinstance(value, BaseMessage):
        return []
    if isinstance(value, BaseModel):
        return [f"{path}: {type(value).__name__}"]
    if isinstance(value, dict):
        return [found for key, item in value.items() for found in _no_pydantic(item, f"{path}.{key}")]
    if isinstance(value, list | tuple):
        return [found for index, item in enumerate(value) for found in _no_pydantic(item, f"{path}[{index}]")]
    return []


async def test_every_state_value_restores_to_its_type_and_none_is_a_pydantic_model():
    serde = _build_checkpointer_serde()
    model = ScriptedChatModel(script=[AIMessage(content="Antwort.")])
    chat = deep_harness(model, checkpointer=InMemorySaver(serde=serde))

    await chat.turn(
        "Was steht im Plan?",
        thread_id="conv-roundtrip",
        available_documents=[AvailableDocument(file_name="plan.pdf")],
        focus_region=FocusRegion(page=1, x=0.1, y=0.1, w=0.2, h=0.2),
    )

    values = (await chat.agent.graph.aget_state(thread_config("conv-roundtrip"))).values
    assert values["messages"]
    assert _no_pydantic(values) == []
    for key, value in values.items():
        restored = serde.loads_typed(serde.dumps_typed(value))
        assert type(restored) is type(value), key
        assert restored == value, key


def test_a_region_a_checkpoint_kept_from_before_its_module_moved_restores_as_its_corners():
    legacy = (
        "agent.common.wire_v2",
        "FocusRegion",
        {"page": 2, "x": 0.25, "y": 0.5, "w": 0.5, "h": 0.25},
        "model_validate_json",
    )
    packed = ormsgpack.packb(ormsgpack.Ext(EXT_PYDANTIC_V2, ormsgpack.packb(legacy)))

    restored = _build_checkpointer_serde().loads_typed(("msgpack", packed))

    assert isinstance(restored, FocusRegion)
    assert restored.points == [[0.25, 0.5], [0.75, 0.5], [0.75, 0.75], [0.25, 0.75]]
