from __future__ import annotations

import re
from collections.abc import Iterable
from html import unescape
from urllib.parse import urldefrag
from urllib.parse import urljoin
from urllib.parse import urlsplit

from agent.citations.entries import normalize_url
from agent.citations.handed_links import MAX_LINKS
from agent.citations.handed_links import links_in

FILE_ENDINGS = (".pdf", ".zip", ".dwg", ".dxf", ".ifc", ".docx", ".doc", ".xlsx", ".xls", ".pptx", ".rtf")

_TARGET_RE = re.compile(r"\]\(\s*<?(?P<target>[^\s<>)]+(?:\([^\s<>)]*\)[^\s<>)]*)*)")


class OpenableLinks:
    """The addresses a person wrote, and those on the pages reached from them: a model may open these and no other."""

    def __init__(self, urls: Iterable[str] = ()) -> None:
        self._known: dict[str, str] = {}
        self.add(urls)

    def add(self, urls: Iterable[str]) -> None:
        for url in urls:
            if len(self._known) >= MAX_LINKS:
                return
            address = urldefrag(url).url
            self._known.setdefault(normalize_url(address), address)

    def add_written(self, text: str) -> None:
        self.add(links_in(text))

    def address_of(self, url: str) -> str | None:
        return self._known.get(normalize_url(urldefrag(url).url))

    def all(self) -> list[str]:
        return list(self._known.values())


def links_on_page(page_url: str, text: str) -> list[str]:
    absolute = " ".join(urljoin(page_url, unescape(match.group("target"))) for match in _TARGET_RE.finditer(text))
    return list(dict.fromkeys([*links_in(absolute), *links_in(text)]))


def linked_files(urls: Iterable[str]) -> list[str]:
    return [url for url in urls if urlsplit(url).path.lower().endswith(FILE_ENDINGS)]
