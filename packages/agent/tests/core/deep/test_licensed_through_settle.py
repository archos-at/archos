from __future__ import annotations

import json

import pytest
from agent_testing.deep_turn import run_deep_turn
from agent_testing.deep_turn import tool_call
from agent_testing.grounding import grounding_hit
from langchain_core.messages import AIMessage
from langchain_core.tools import tool
from langgraph.checkpoint.memory import InMemorySaver

from agent.common.grounding_block import GroundingBlock
from agent.common.grounding_block import render_grounding_block
from agent.common.licensed_text import LicenceTerms

pytestmark = pytest.mark.usefixtures("kb_source")

CAP = 120
LICENSED = "\n".join(
    [
        "4.3 Brüstungen und Geländer. Die Höhe von Absturzsicherungen ist von der Standfläche zu messen.",
        *(
            f"| Zeile {row:02d} | Absturzhöhe bis {row * 3 + 2},{row % 10} m | Mindesthöhe {90 + row * 3} cm "
            f"| Öffnungsweite höchstens {11 + row % 4} cm | Anmerkung {chr(65 + row)}{row * 7} |"
            for row in range(1, 25)
        ),
    ]
)
SHINGLE = LICENSED[1500:1560]
QUOTE = LICENSED.splitlines()[12][2:70].strip()


@tool(description="Search the office's norms.")
def knowledge_search(query: str) -> str:
    hit = grounding_hit(
        file_name="oenorm_b_1600.pdf",
        shelf="office_shelf",
        collection="office-org-a",
        display_title="ÖNORM B 1600",
        clause="4.3",
        body=LICENSED,
        licence=LicenceTerms(licence_class="licensed", quote_max_chars=CAP, ai_processing=True),
    )
    return render_grounding_block(
        GroundingBlock(preamble="Found 1 result.", degraded_banner="", hits=(hit,), lanes=(), tool="knowledge_search")
    )


def _bytes(value) -> list[bytes]:
    if isinstance(value, bytes | bytearray):
        return [bytes(value)]
    if isinstance(value, str):
        return [value.encode()]
    if isinstance(value, dict):
        return [part for key, item in value.items() for part in (*_bytes(key), *_bytes(item))]
    if isinstance(value, list | tuple | set):
        return [part for item in value for part in _bytes(item)]
    return []


async def test_a_licensed_passage_verifies_a_later_quote_and_rests_nowhere_whole():
    saver = InMemorySaver()
    answer = f"Laut Tabelle gilt [1]:\n\n> „{QUOTE}“ [1]\n\n## Quellen\n- [1] oenorm_b_1600.pdf, p.12"
    turn = await run_deep_turn(
        [tool_call("knowledge_search", {"query": "Brüstung"}), AIMessage(answer)],
        [knowledge_search],
        licensed_text=True,
        saver=saver,
    )

    assert SHINGLE in LICENSED and QUOTE not in LICENSED[:CAP]
    assert turn.answer_result["answer_quotes_verified"] is True
    stored = b"".join(_bytes([saver.storage, saver.writes, saver.blobs]))
    assert "⟦licensed:".encode() in stored, "the transcript holds the reference"
    assert SHINGLE.encode() not in stored, "no checkpoint holds the passage's text"
    assert SHINGLE not in json.dumps(turn.answer_result, ensure_ascii=False)
