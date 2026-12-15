from __future__ import annotations

from unittest.mock import patch

from knowledge_layer.chat_binding import HIDDEN
from knowledge_layer.chat_binding import PATHLESS_SHELF
from knowledge_layer.chat_binding import _schema
from pydantic import BaseModel

from agent.common.retired_calls import RETIRED_CALL_TAG


class _Search(BaseModel):
    query: str
    shelf: str | None = None
    folder: str | None = None
    file_name: str | None = None


def _tags(**args: str) -> list:
    with patch("agent.observability.langfuse_trace_attributes.add_trace_tag") as tag:
        _schema(_Search, (), HIDDEN)(query="Brandschutz", **args)
    return [call.args[0] for call in tag.call_args_list]


def test_meine_ablage_has_no_path_so_its_shelf_is_no_retired_call() -> None:
    assert _tags(shelf=PATHLESS_SHELF) == []


def test_a_shelf_a_path_names_is_a_retired_call() -> None:
    assert _tags(shelf="project") == [RETIRED_CALL_TAG]
    assert _tags(shelf=PATHLESS_SHELF, folder="Gutachten") == [RETIRED_CALL_TAG]
