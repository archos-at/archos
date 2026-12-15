from __future__ import annotations

import pytest
from knowledge_layer.browse.tool import folder_without_mount


@pytest.mark.parametrize(
    ("given", "folder"),
    [
        ("/project/Gutachten/", "Gutachten"),
        ("/office/Vorlagen/Pläne", "Vorlagen/Pläne"),
        ("/chat/", None),
        ("Gutachten/Statik", "Gutachten/Statik"),
        ("project/Gutachten", "project/Gutachten"),
        ("", None),
        (None, None),
    ],
)
def test_a_folder_path_ls_printed_reaches_the_same_folder(given: str | None, folder: str | None) -> None:
    assert folder_without_mount(given) == folder
