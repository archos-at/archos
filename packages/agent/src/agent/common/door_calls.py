from __future__ import annotations

import json
from typing import Any

PASSAGE_READ = "passage-read"
KNOWLEDGE_SEARCH = "knowledge-search"
LAW_LOOKUP = "law-lookup"

_LINE_SEPARATORS = {ord(char): f"\\u{ord(char):04x}" for char in "\x85\u2028\u2029"}


def door_call(operation: str, **arguments: Any) -> str:
    given = {key: value for key, value in arguments.items() if value is not None}
    call = json.dumps({"name": operation, "input": given}, ensure_ascii=False, separators=(",", ":"))
    return f"call-operation {call.translate(_LINE_SEPARATORS)}"
