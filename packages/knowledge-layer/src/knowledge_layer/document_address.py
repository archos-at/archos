from __future__ import annotations

import re
import unicodedata
from collections.abc import Callable
from collections.abc import Iterable
from collections.abc import Sequence

_DOCUMENT_ID_PREFIX = "doc:id:"

_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.IGNORECASE | re.ASCII)


def _key(text: str | None) -> str:
    return unicodedata.normalize("NFC", text or "").strip().casefold()


def _folder_key(folder: str | None) -> str:
    return "/".join(part for part in (_key(part) for part in (folder or "").split("/")) if part)


def citation_form(folder: str | None, file_name: str) -> str:
    folder = (folder or "").strip().strip("/")
    return f"{folder}/{file_name}" if folder else f"/{file_name}"


def _spellings(text: str) -> list[str]:
    from agent.citations.citation_keys import parse_citation_key

    raw = unicodedata.normalize("NFC", text or "").strip()
    cited, _page = parse_citation_key(raw)
    return list(dict.fromkeys(spelling for spelling in (raw, cited.strip()) if spelling))


def _document_id_of(text: str) -> str:
    return text[len(_DOCUMENT_ID_PREFIX) :].strip() if text.casefold().startswith(_DOCUMENT_ID_PREFIX) else text


def document_id_named(text: str) -> str | None:
    spelled = unicodedata.normalize("NFC", text or "").strip()
    if spelled.casefold().startswith(_DOCUMENT_ID_PREFIX):
        return _document_id_of(spelled) or None
    return spelled if _UUID.fullmatch(spelled) else None


def names_document_id(text: str, document_id: str | None) -> bool:
    return bool(document_id) and _document_id_of(unicodedata.normalize("NFC", text or "").strip()) == document_id


def addressed[Candidate](
    candidates: Sequence[Candidate],
    text: str,
    *,
    names: Callable[[Candidate], Iterable[str]],
    folder: Callable[[Candidate], str | None],
    shown_path: Callable[[Candidate], str | None],
    document_id: Callable[[Candidate], str | None],
) -> list[Candidate]:
    def by_id(spelling: str) -> list[Candidate]:
        wanted = _document_id_of(spelling)
        return [candidate for candidate in candidates if wanted and document_id(candidate) == wanted]

    def by_path(spelling: str) -> list[Candidate]:
        if "/" not in spelling or spelling.endswith("/"):
            return []
        wanted = _folder_key(spelling)
        return [
            candidate
            for candidate in candidates
            if wanted in _paths(shown_path(candidate), folder(candidate), names(candidate))
        ]

    def by_name(spelling: str) -> list[Candidate]:
        wanted = _key(spelling)
        return [candidate for candidate in candidates if any(_key(name) == wanted for name in names(candidate))]

    def by_leaf(spelling: str) -> list[Candidate]:
        wanted = _key(spelling)
        return [candidate for candidate in candidates if wanted and _key(_leaf(shown_path(candidate))) == wanted]

    spellings = _spellings(text)
    found = (read(spelling) for read in (by_id, by_path, by_name, by_leaf) for spelling in spellings)
    return next((candidates_found for candidates_found in found if candidates_found), [])


def _leaf(path: str | None) -> str:
    return (path or "").rpartition("/")[2]


def _paths(shown_path: str | None, folder: str | None, names: Iterable[str]) -> set[str]:
    in_folder = [citation_form(folder, name) for name in (*names, _leaf(shown_path)) if name]
    return {_folder_key(path) for path in (*in_folder, shown_path or "") if path}
