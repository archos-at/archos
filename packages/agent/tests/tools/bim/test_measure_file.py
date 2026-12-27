from __future__ import annotations

import json
from typing import Any

import pytest
from langgraph.store.memory import InMemoryStore

from agent.tools import door_records
from agent.tools.bim import handover
from agent.tools.bim.handover import keep_measure_result
from agent.tools.bim.measure_register import _render
from agent.tools.documents import draft_store
from agent.tools.documents.draft_store import DRAFT_ROOT
from agent.tools.documents.draft_store import DraftBackend
from agent.tools.documents.draft_store import draft_namespace
from agent.tools.execute import tool_data

CONVERSATION = "conv-measure-file"
SOURCE = {"resolved": True, "model": {"filename": "haus.ifc"}}
SVG = '<?xml version="1.0"?>\n<svg><text>Küche</text></svg>\n'
IDS = '<?xml version="1.0" encoding="UTF-8"?>\n<ids><title>Was im Modell fehlt</title></ids>\n'
DRAWN = {
    "file": {"name": "plan-1a2b3c4d.svg", "mediaType": "image/svg+xml", "text": SVG},
    "bytes": len(SVG.encode()),
    "seconds": 5.1,
}
MISSING = {
    "file": {"name": "fehlt-1a2b3c4d.ids", "mediaType": "application/xml", "text": IDS},
    "bytes": len(IDS.encode()),
    "specifications": 1,
    "exported": ["TrueNorth"],
    "notExportable": [],
    "summary": "1 Spezifikation.",
}


@pytest.fixture
def store(monkeypatch: pytest.MonkeyPatch) -> InMemoryStore:
    memory = InMemoryStore()

    async def _store(dsn: str | None = None) -> InMemoryStore:
        return memory

    monkeypatch.setattr(draft_store, "get_draft_store", _store)
    monkeypatch.setattr(tool_data.project_context, "get_conversation_id_from_context", lambda: CONVERSATION)
    return memory


async def _through_the_door(operation: str, payload: dict[str, Any]) -> str:
    with door_records.recording_door_records() as recorded:
        handed = await keep_measure_result(operation, "", SOURCE, payload, [])
        records = json.loads(json.dumps(recorded.records()))
    answered = "\n".join(line for line in (_render(operation, payload, source=SOURCE), handed) if line)
    return (await door_records.replay(answered, records)).text


@pytest.mark.parametrize("operation,payload", [("draw", DRAWN), ("shopping_list", MISSING)])
async def test_a_file_the_engine_made_lands_in_the_working_directory(store, operation, payload) -> None:
    text = await _through_the_door(operation, payload)

    path = f"{DRAFT_ROOT}{payload['file']['name']}"
    kept = await DraftBackend(store=store, conversation_id=CONVERSATION).aread_file(path)
    assert kept == payload["file"]["text"].encode()
    assert path in text and "present_draft" in text
    assert payload["file"]["text"] not in text


async def test_what_is_handed_to_execute_leaves_the_files_text_out(store) -> None:
    await _through_the_door("shopping_list", MISSING)

    [kept] = store.search(("conversation", CONVERSATION, "scratch"), limit=10)
    assert "Was im Modell fehlt" not in json.dumps(kept.value, ensure_ascii=False)
    assert "TrueNorth" in json.dumps(kept.value)


async def test_a_drawing_the_door_cannot_carry_is_said_to_be_too_large(store, monkeypatch) -> None:
    monkeypatch.setattr(handover, "MAX_FILE_BYTES", 20)

    text = await _through_the_door("draw", DRAWN)

    assert "too large" in text and "storey" in text
    assert store.search(draft_namespace(CONVERSATION), limit=10) == []


async def test_a_run_without_a_conversation_says_the_file_was_not_kept(store, monkeypatch) -> None:
    monkeypatch.setattr(tool_data.project_context, "get_conversation_id_from_context", lambda: None)

    text = await _through_the_door("draw", DRAWN)

    assert "plan-1a2b3c4d.svg was not kept" in text
    assert store.search(draft_namespace(CONVERSATION), limit=10) == []


async def test_a_failing_store_is_said_and_leaves_the_answer_standing(store, monkeypatch) -> None:
    async def _down(conversation_id: str, dsn: str | None = None) -> DraftBackend:
        raise RuntimeError("store is down")

    monkeypatch.setattr(draft_store, "get_draft_backend", _down)

    text = await _through_the_door("draw", DRAWN)

    assert "plan-1a2b3c4d.svg was not kept" in text
    assert "Do NOT read dimensions off the image" in text
