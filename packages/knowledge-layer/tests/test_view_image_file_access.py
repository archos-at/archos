from __future__ import annotations

import io

import pytest
from knowledge_layer import view_image
from PIL import Image

from agent.common.stored_file import StoredFile
from agent.common.tool_facts import collecting_facts


def _picture() -> bytes:
    held = io.BytesIO()
    Image.new("RGB", (8, 8)).save(held, "PNG")
    return held.getvalue()


@pytest.mark.parametrize(
    ("stored_bytes", "noted"),
    [(None, "not_reached"), (b"no picture", "unread"), (_picture(), "")],
    ids=["no bytes", "no picture", "shown"],
)
async def test_an_uploaded_image_counts_as_opened_only_once_it_was_shown(monkeypatch, stored_bytes, noted) -> None:
    async def locate(*_args, **_kwargs):
        return StoredFile("org", "file")

    async def read(*_args):
        return stored_bytes

    monkeypatch.setattr(view_image, "locate", locate)
    monkeypatch.setattr(view_image, "_read", read)
    limits = view_image.ViewLimits(max_dim=64, timeout=5)

    with collecting_facts() as facts:
        await view_image._uploaded_image("Foto.png", "proj_1", None, limits, "look", None)

    assert facts.file_access == [("Foto.png", noted)]
