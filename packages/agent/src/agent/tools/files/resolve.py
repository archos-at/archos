from __future__ import annotations

from dataclasses import dataclass
from typing import Any
from typing import Literal

from agent.cards.registry import get_card_registry
from agent.common.document_names import documents_named
from agent.common.document_names import name_key
from agent.common.document_names import nfc
from agent.common.source_kinds import Shelf
from agent.common.source_kinds import parse_shelf
from agent.knowledge.turn_inventory import get_turn_documents

DocumentSource = Literal["project", "office"]

_SHELF_SOURCES: dict[Shelf, DocumentSource] = {Shelf.PROJECT: "project", Shelf.OFFICE_SHELF: "office"}

_MAX_NAMED_CANDIDATES = 8

PROPOSED_FOLDERS = "proposed_folders"


def _attr(row: Any, name: str) -> Any:
    return row.get(name) if isinstance(row, dict) else getattr(row, name, None)


@dataclass(frozen=True)
class Refusal:
    message: str


@dataclass(frozen=True)
class ResolvedDocument:
    file_name: str
    source: DocumentSource
    folder_path: str
    document_id: str | None = None
    display_title: str = ""

    @property
    def path(self) -> str:
        return f"{self.folder_path}/{self.file_name}" if self.folder_path else self.file_name

    @property
    def paths(self) -> frozenset[str]:
        return frozenset({name_key(self.path)})

    def holds(self, name: str) -> bool:
        return name_key(name) in {name_key(self.file_name), name_key(self.display_title)}

    def shown(self) -> str:
        where = f"in „{self.folder_path}“" if self.folder_path else "at the top level"
        return f"`{self.file_name}` {where}" + (f" (document id {self.document_id})" if self.document_id else "")


def _rows() -> list[ResolvedDocument]:
    out: list[ResolvedDocument] = []
    for row in get_turn_documents():
        source = _SHELF_SOURCES.get(parse_shelf(_attr(row, "shelf")))
        file_name = nfc(str(_attr(row, "file_name") or ""))
        if source is None or not file_name:
            continue
        out.append(
            ResolvedDocument(
                file_name=file_name,
                source=source,
                folder_path=nfc(str(_attr(row, "folder_path") or "")).strip("/"),
                document_id=str(_attr(row, "document_id") or "").strip() or None,
                display_title=nfc(str(_attr(row, "display_title") or "")),
            )
        )
    return out


def _named(candidates: list[ResolvedDocument]) -> str:
    names = [name_key(doc.file_name) for doc in candidates]
    shown = [
        doc.shown() if names.count(name_key(doc.file_name)) > 1 else f"`{doc.file_name}`"
        for doc in candidates[:_MAX_NAMED_CANDIDATES]
    ]
    rest = len(candidates) - len(shown)
    return ", ".join(shown) + (f" (und {rest} weitere)" if rest > 0 else "")


def resolve_document(name: str) -> ResolvedDocument | Refusal:
    wanted = name_key(name)
    if not wanted:
        return Refusal("Error: No file name was given. Name the file exactly as it appears in the inventory.")

    rows = _rows()
    if not rows:
        return Refusal(
            "Error: This conversation sees no project or office-shelf files, so there is nothing "
            "to organise. Say so instead of making a proposal."
        )

    candidates = documents_named(name, rows)
    if len(candidates) == 1:
        return candidates[0]
    if len(candidates) > 1:
        return Refusal(
            f"Ambiguous: „{nfc(name)}“ matches {_named(candidates)}. Ask the user which file is meant, and "
            "call the tool again with the exact file name, or with its folder path (Ordner/Name, /Name at the "
            "top level) or document id when two share a name."
        )

    return Refusal(
        f"Not found: „{nfc(name)}“ is not in this conversation's inventory. Give the "
        "exact file name from the inventory or ask the user for it — do not guess."
    )


def documents_in(folder_path: str, source: DocumentSource) -> list[ResolvedDocument]:
    wanted = name_key(folder_path).strip("/")
    return [doc for doc in _rows() if doc.source == source and name_key(doc.folder_path) == wanted]


def known_folders(source: DocumentSource) -> list[str]:
    paths: set[str] = set()
    for doc in _rows():
        if doc.source != source or not doc.folder_path:
            continue
        segments = [segment for segment in doc.folder_path.split("/") if segment.strip()]
        for depth in range(1, len(segments) + 1):
            paths.add("/".join(segments[:depth]))
    return sorted(paths, key=str.casefold)


def proposed_folders() -> list[str]:
    registry = get_card_registry()
    return [str(path) for path in registry.held(PROPOSED_FOLDERS)] if registry is not None else []


def note_proposed_folder(path: str) -> None:
    registry = get_card_registry()
    if registry is not None:
        registry.hold(PROPOSED_FOLDERS, path)


def is_proposed(folder: str) -> bool:
    key = name_key(folder)
    return key not in {name_key(path) for path in known_folders("project")} and key in {
        name_key(path) for path in proposed_folders()
    }


_ROOT_WORDS = frozenset({"", "/", ".", "root", "stamm", "projektstamm", "hauptordner", "oberste ebene"})


def resolve_folder(path: str, source: DocumentSource, *, proposed: bool = True) -> str | Refusal:
    wanted = name_key(path)
    if wanted in _ROOT_WORDS:
        return ""

    folders = known_folders(source)
    known = {name_key(folder) for folder in folders}
    pending = [folder for folder in proposed_folders() if name_key(folder) not in known] if proposed else []
    folders = sorted({*folders, *pending}, key=str.casefold)
    if not folders and source == "office":
        return Refusal(f"Not found: The office library has no folders that hold a file, so no „{nfc(path)}“ either.")
    if not folders:
        return Refusal(
            f"Not found: This project has no folders yet, so no „{nfc(path)}“ either. Propose a folder with "
            '`propose_file_change(operation="create_folder")` before you put anything in it.'
        )

    for candidates in (
        [folder for folder in folders if name_key(folder) == wanted],
        [folder for folder in folders if name_key(folder.rsplit("/", 1)[-1]) == wanted],
    ):
        if len(candidates) == 1:
            return candidates[0]
        if len(candidates) > 1:
            listed = ", ".join(f"`{folder}`" for folder in candidates[:_MAX_NAMED_CANDIDATES])
            return Refusal(f"Ambiguous: „{nfc(path)}“ matches {listed}. Ask which folder is meant.")

    listed = ", ".join(f"`{folder}`" for folder in folders[:_MAX_NAMED_CANDIDATES])
    return Refusal(
        f"Not found: There is no folder „{nfc(path)}“ among the folders that hold a file in the inventory or "
        f"were proposed in this turn: {listed}. Name one of them or first propose the new folder with "
        '`propose_file_change(operation="create_folder")`.'
    )
