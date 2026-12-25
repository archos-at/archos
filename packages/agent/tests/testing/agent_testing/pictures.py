"""The product draws and encodes each distinct picture once per test process; the same one again is handed back."""

from __future__ import annotations

import functools
import hashlib
from typing import Any

from agent.drawings import symbol_views
from agent.tools.drawings import sheet_source

_encode = symbol_views._encoded
_encoded: dict[bytes, bytes] = {}


@functools.lru_cache(maxsize=4)
def rendered_once(data: bytes, page: int, long_side: int) -> Any:
    return sheet_source.page_render(data, page)(long_side)


def encoded_once(image: Any) -> bytes:
    drawn = hashlib.sha256(f"{image.mode} {image.size} ".encode() + image.tobytes()).digest()
    if drawn not in _encoded:
        _encoded[drawn] = _encode(image)
    return _encoded[drawn]
