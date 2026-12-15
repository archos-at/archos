from __future__ import annotations

import pytest
from knowledge_layer.browse.tool import shelf_and_folder


@pytest.mark.parametrize(
    ("given", "shelf", "folder"),
    [
        ("/project/Gutachten/", "project", "Gutachten"),
        ("/office/Vorlagen/Pläne", "office_shelf", "Vorlagen/Pläne"),
        ("/office/Vorlagen/", "office_shelf", "Vorlagen"),
        ("/chat/", "session", None),
        ("/law/", "base", None),
        ("/law/oib/", "base", None),
        ("/law/oib/OIB-RL 2", "base", "OIB-RL 2"),
        ("Gutachten/Statik", None, "Gutachten/Statik"),
        ("project/Gutachten", None, "project/Gutachten"),
        ("", None, None),
        (None, None, None),
    ],
)
def test_a_folder_path_ls_printed_keeps_its_shelf(given: str | None, shelf: str | None, folder: str | None) -> None:
    assert shelf_and_folder(given) == (shelf, folder)
