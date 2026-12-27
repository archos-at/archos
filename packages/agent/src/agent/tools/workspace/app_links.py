from __future__ import annotations

import json
from collections.abc import Iterator
from typing import Any
from urllib.parse import urlsplit

from agent.citations.handed_links import links_in

LINK_KEY = "url"

IN_THE_APP = "/app/"


def _link_values(answer: Any) -> Iterator[str]:
    waiting = [answer]
    while waiting:
        value = waiting.pop()
        held = value if isinstance(value, dict) else {}
        if isinstance(link := held.get(LINK_KEY), str):
            yield link
        waiting.extend(reversed(value if isinstance(value, list) else list(held.values())))


def _opens_in_the_app(link: str) -> bool:
    try:
        return urlsplit(link).path.startswith(IN_THE_APP)
    except ValueError:
        return False


def app_links_in(structured: Any) -> list[str]:
    in_the_app = [link for link in _link_values(structured) if _opens_in_the_app(link)]
    return links_in(json.dumps(in_the_app))
