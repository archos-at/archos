"""Tests that draw the same picture share it, except while testmon ties each test to the code that draws."""

from __future__ import annotations

import functools
import hashlib
from typing import Any

from agent.drawings import symbol_views
from agent.tools.drawings import sheet_source
from agent_testing.measured_child import recording_of_this_test

_encode = symbol_views._encoded
_encoded: dict[bytes, bytes] = {}


def _render(data: bytes, page: int, long_side: int) -> Any:
    return sheet_source.page_render(data, page)(long_side)


_shared_render = functools.lru_cache(maxsize=4)(_render)


def rendered_once(data: bytes, page: int, long_side: int) -> Any:
    render = _render if recording_of_this_test() else _shared_render
    return render(data, page, long_side)


def encoded_once(image: Any) -> bytes:
    if recording_of_this_test():
        return _encode(image)
    drawn = hashlib.sha256(f"{image.mode} {image.size} ".encode() + image.tobytes()).digest()
    if drawn not in _encoded:
        _encoded[drawn] = _encode(image)
    return _encoded[drawn]
