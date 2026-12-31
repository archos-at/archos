from __future__ import annotations

import json
import re
from collections.abc import Callable
from collections.abc import Collection
from collections.abc import Iterator
from html import unescape
from itertools import islice
from typing import Any
from urllib.parse import unquote
from urllib.parse import urlunparse

from agent.citations.entries import TRACKING_PARAMS
from agent.citations.entries import split_url
from agent.common.url_safety import has_signed_query
from agent.common.url_safety import host_problem

MAX_LINKS = 300
MAX_LINK_CHARS = 2_000
MAX_MARKED_CHARS = 300

_CHAR = r"[^\s<>\"'`\\|\[\]()]"
_URL = rf"(?i:https)://(?:\({_CHAR}*\)|{_CHAR})+"
_IN_PROSE = rf"{_URL}(?<![.,;:!?*_„“”‚‘’»«‹›])"
_URL_RE = re.compile(_IN_PROSE)
_JSON_ESCAPE_RE = re.compile(r"\\(?:u00([2-7][0-9a-fA-F])|/)")
_WRITTEN_RE = re.compile(
    rf"!?\[(?P<label>[^\]\n]*)\]\(\s*<?(?P<target>{_URL})>?(?:\s+\"[^\"\n]*\")?\s*\)|(?P<bare>{_IN_PROSE})"
)


def links_in(said: str) -> list[str]:
    """The addresses a service answered with that a person may be given: public, and good without a key inside them."""
    written = (
        match.group(0).replace("&amp;", "&")
        for text in _texts(said)
        for match in _URL_RE.finditer(_without_escapes(text))
    )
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


def _without_escapes(text: str) -> str:
    return _JSON_ESCAPE_RE.sub(lambda escape: chr(int(escape.group(1), 16)) if escape.group(1) else "/", text)


def _shorter(url: str) -> Iterator[str]:
    parts = split_url(url)
    kept = [pair for pair in parts.query.split("&") if pair.partition("=")[0].lower() not in TRACKING_PARAMS]
    untracked = parts._replace(query="&".join(kept))
    for shorter in (untracked, parts._replace(fragment=""), untracked._replace(fragment="")):
        yield urlunparse(shorter)


def _however_spelled(url: str) -> str:
    parts = split_url(unescape(url))
    scheme, netloc, path = parts.scheme.lower(), parts.netloc.lower(), parts.path.removesuffix("/")
    return unquote(urlunparse(parts._replace(scheme=scheme, netloc=netloc, path=path)))


def _file_and_page_with_marked_words(url: str) -> tuple[str, str] | None:
    parts = split_url(unescape(url))
    file, place = [], []
    for pair in filter(None, parts.query.split("&")):
        name, _, value = pair.partition("=")
        if name == "page" and value.isascii() and value.isdigit():
            place.append(pair)
        elif name == "highlight" and value and len(unquote(value)) <= MAX_MARKED_CHARS:
            place.append(pair)
        else:
            file.append(pair)
    if len({pair.partition("=")[0] for pair in place}) != len(place) or parts.fragment:
        return None
    return urlunparse(parts._replace(query="&".join(file))), "&".join(place)


class HandedLinks:
    def __init__(self) -> None:
        self._known: dict[str, str] = {}
        self._files: dict[str, str] = {}

    def add(self, urls: Collection[str]) -> None:
        for url in urls:
            self._known[_however_spelled(url)] = url
            for shorter in _shorter(url):
                self._known.setdefault(_however_spelled(shorter), shorter)

    def add_files(self, urls: Collection[str]) -> None:
        """Files of the workspace that were read: an answer may open them at any page and mark words there."""
        self.add(urls)
        for url in urls:
            if at := _file_and_page_with_marked_words(url):
                self._files[_however_spelled(at[0])] = at[0]

    def _file(self, url: str) -> str | None:
        at = _file_and_page_with_marked_words(url) if self._files else None
        file = self._files.get(_however_spelled(at[0])) if at else None
        if at is None or file is None:
            return None
        return f"{file}{'&' if '?' in file else '?'}{at[1]}" if at[1] else file

    def opens_a_file(self, text: str) -> bool:
        return any(self._file(match.group("bare") or match.group("target")) for match in _WRITTEN_RE.finditer(text))

    def around(self, text: str, clean: Callable[[str], str]) -> str:
        """Cleans the text and leaves the links in it that a service handed over, each as the service gave it."""
        out: list[str] = []
        cursor = 0
        for match in _WRITTEN_RE.finditer(text) if self._known else ():
            written = match.group("bare") or match.group("target")
            url = self._known.get(_however_spelled(written)) or self._file(written)
            if url is None:
                continue
            out += [clean(text[cursor : match.start()]), _as_a_link(match.group("label"), url)]
            cursor = match.end()
        return "".join([*out, clean(text[cursor:])])


def _as_a_link(label: str | None, url: str) -> str:
    return f"[{label}]({url})" if label and "://" not in label else url
