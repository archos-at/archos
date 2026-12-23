from __future__ import annotations

import json
import re
from collections.abc import Callable
from collections.abc import Collection
from collections.abc import Iterator
from itertools import islice
from typing import Any

from agent.citations.entries import normalize_url
from agent.common.url_safety import has_signed_query
from agent.common.url_safety import host_problem

MAX_LINKS = 300
MAX_LINK_CHARS = 2_000

_CHAR = r"[^\s<>\"'`\\|\[\]()]"
_URL = rf"https://(?:\({_CHAR}*\)|{_CHAR})+"
_IN_PROSE = rf"{_URL}(?<![.,;:!?*_])"
_URL_RE = re.compile(_IN_PROSE)
_WRITTEN_RE = re.compile(
    rf"!?\[(?P<label>[^\]\n]*)\]\(\s*<?(?P<target>{_URL})>?(?:\s+\"[^\"\n]*\")?\s*\)|(?P<bare>{_IN_PROSE})"
)


def links_in(said: str) -> list[str]:
    """The addresses a service answered with that a person may be given: public, and good without a key inside them."""
    written = (match.group(0) for text in _texts(said) for match in _URL_RE.finditer(text))
    return list(islice(dict.fromkeys(url for url in written if _may_be_given(url)), MAX_LINKS))


def _may_be_given(url: str) -> bool:
    return len(url) <= MAX_LINK_CHARS and host_problem(url) is None and not has_signed_query(url)


def _texts(said: str) -> Iterator[str]:
    try:
        waiting: list[Any] = [json.loads(said)]
    except ValueError, RecursionError:
        yield said
        return
    while waiting:
        value = waiting.pop()
        if isinstance(value, str):
            yield value
        elif isinstance(value, dict | list):
            held = list(value.values()) if isinstance(value, dict) else value
            waiting.extend(reversed(held))


class HandedLinks:
    def __init__(self) -> None:
        self._known: set[str] = set()

    def add(self, urls: Collection[str]) -> None:
        self._known.update(normalize_url(url) for url in urls)

    def around(self, text: str, clean: Callable[[str], str]) -> str:
        """Cleans the text and leaves the links in it that a service handed over."""
        handed = [match for match in _WRITTEN_RE.finditer(text) if self._holds(match)] if self._known else []
        out: list[str] = []
        cursor = 0
        for match in handed:
            out += [clean(text[cursor : match.start()]), _as_a_link(match)]
            cursor = match.end()
        return "".join([*out, clean(text[cursor:])])

    def _holds(self, match: re.Match[str]) -> bool:
        return normalize_url(_address(match)) in self._known


def _address(match: re.Match[str]) -> str:
    return match.group("bare") or match.group("target")


def _as_a_link(match: re.Match[str]) -> str:
    label = match.group("label")
    return f"[{label}]({_address(match)})" if label and "://" not in label else _address(match)
