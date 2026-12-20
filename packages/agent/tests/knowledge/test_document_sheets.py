from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import patch

from agent.common import bff_http
from agent.knowledge.document_sheets import SHEETS_PATH
from agent.knowledge.document_sheets import SheetFacts
from agent.knowledge.document_sheets import read_document_sheets
from agent.knowledge.document_sheets import sheet_facts

DOC_ID = "1ff98258-d47c-4636-9d9c-81149342c013"


def test_it_reads_the_sheets_the_sheet_index_holds_for_one_document():
    body = {
        "sheets": [
            {"page": 2, "kind": "drawing", "drawingNumber": "A-EG-102", "revisionIndex": "C", "scale": "1:50"},
            {"page": 1, "kind": "drawing", "drawingNumber": "A-EG-101", "revisionIndex": "C", "scale": "1:100"},
        ]
    }
    with patch.object(bff_http, "get_json", return_value=body) as get_json:
        sheets = read_document_sheets("org_1", DOC_ID)

    assert [sheet.scale for sheet in sheets] == ["1:100", "1:50"]
    assert get_json.call_args.args[0] == SHEETS_PATH
    assert get_json.call_args.kwargs["query"] == {"organizationId": "org_1", "documentId": DOC_ID}


def test_without_an_answer_or_an_id_there_are_no_sheets():
    with patch.object(bff_http, "get_json", side_effect=bff_http.BffUnreachableError("down")):
        assert read_document_sheets("org_1", DOC_ID) == ()
    with patch.object(bff_http, "get_json") as get_json:
        assert read_document_sheets(None, DOC_ID) == ()
        assert read_document_sheets("org_1", None) == ()
        get_json.assert_not_called()


def test_page_map_entries_and_wire_rows_read_alike_and_a_page_without_a_title_block_is_left_out():
    entry = SimpleNamespace(page=1, drawing_number="A-EG-101", revision_index="B", scale=" 1:100 ")
    blank = {"page": 2, "kind": "text", "drawingNumber": None, "revisionIndex": None, "scale": None}

    expected = SheetFacts(page=1, drawing_number="A-EG-101", revision_index="B", scale="1:100")
    assert sheet_facts([entry, blank]) == (expected,)
