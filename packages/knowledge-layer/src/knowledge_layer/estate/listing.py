from __future__ import annotations

from collections.abc import Mapping
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from agent.common.estate_paths import ESTATE_MOUNTS
from agent.common.estate_paths import MOUNT_ROOTS
from agent.common.estate_paths import EstatePath
from agent.common.estate_paths import Mount
from knowledge_layer.browse import _card_lines
from knowledge_layer.browse import fold
from knowledge_layer.browse import folder_cards

from .backend import EstateFile
from .backend import glob_files

README = "README.md"

MAX_LS_FILES = 40
MAX_GLOB_FILES = 100

MAX_DEPTH = 4

MOUNT_LABELS: dict[Mount, str] = {
    "project": "this project",
    "office": "the Bürobibliothek, the office's shelf",
    "personal": "Meine Ablage, the person's own shelf, which only they see",
    "chat": "files dropped into this conversation",
    "law": "the OIB-Richtlinien",
}

INDEX_NOTE = "An index, not a source: `read_file` to read, `grep` for wording, `knowledge_search` for meaning."


@dataclass(frozen=True)
class Listing:
    text: str
    files: int | None = None
    folders: int | None = None
    error: bool = False


def _count(number: int, noun: str) -> str:
    return f"{number} {noun}{'' if number == 1 else 's'}"


def _relative_folder(file: EstateFile) -> str:
    return "" if file.mount == "law" else file.row.folder


def in_folder(files: Sequence[EstateFile], mount: Mount, folder: str) -> list[EstateFile]:
    wanted = fold(folder)
    out = []
    for file in files:
        if file.mount != mount:
            continue
        here = fold(_relative_folder(file))
        if not wanted or here == wanted or here.startswith(wanted + "/"):
            out.append(file)
    return out


def stored_folder(files: Sequence[EstateFile], mount: Mount, folder: str) -> str | None:
    wanted = fold(folder)
    if not wanted:
        return ""
    for file in files:
        if file.mount != mount:
            continue
        parts = _relative_folder(file).split("/") if _relative_folder(file) else []
        for depth in range(1, len(parts) + 1):
            candidate = "/".join(parts[:depth])
            if fold(candidate) == wanted:
                return candidate
    return None


def has_real_readme(files: Sequence[EstateFile], mount: Mount, folder: str) -> bool:
    return any(
        file.mount == mount and fold(_relative_folder(file)) == fold(folder) and fold(file.leaf) == fold(README)
        for file in files
    )


def _file_line(file: EstateFile) -> str:
    from agent.knowledge.title_block import title_block_label

    row = file.row
    bits: list[str] = []
    if row.display_title and fold(row.display_title) != fold(row.file_name):
        bits.append(f'"{row.display_title}"')
    if row.page_count:
        bits.append(f"{row.page_count} pp")
    if row.doc_class:
        bits.append(row.doc_class)
    plankopf = title_block_label(row.revision_facts)
    if plankopf:
        bits.append(f"Plankopf {plankopf}")
    date = row.document_date or row.added_at
    if date:
        bits.append(date)
    if row.superseded_by:
        bits.append(f"ersetzt durch {row.superseded_by}")
    elif row.newer_read:
        bits.append(row.newer_read.mark)
    return f"{file.leaf:<34} {' · '.join(bits)}".rstrip()


def _subfolders(files: Sequence[EstateFile], folder: str) -> list[tuple[str, int]]:
    depth = len(folder.split("/")) if folder else 0
    counts: dict[str, int] = {}
    spelling: dict[str, str] = {}
    for file in files:
        here = _relative_folder(file)
        if folder and not f"{fold(here)}/".startswith(f"{fold(folder)}/"):
            continue
        below = here.split("/")[depth:] if here else []
        if below:
            name = spelling.setdefault(fold(below[0]), below[0])
            counts[name] = counts.get(name, 0) + 1
    return sorted(counts.items(), key=lambda item: fold(item[0]))


def _mount_line(mount: Mount, count: int, *, own_shelf: bool) -> str | None:
    if count:
        return f"{MOUNT_ROOTS[mount]:<12} {_count(count, 'document')} · {MOUNT_LABELS[mount]}"
    if mount == "personal" and own_shelf:
        return f"{MOUNT_ROOTS[mount]:<12} {MOUNT_LABELS[mount]}: listed when a path names it"
    return None


def render_root(files: Sequence[EstateFile], *, drafts: bool, own_shelf: bool = False) -> Listing:
    drafted = ", and this conversation's drafts" if drafts else ""
    counts = {mount: sum(1 for file in files if file.mount == mount) for mount in ESTATE_MOUNTS}
    mounts = [line for mount, count in counts.items() if (line := _mount_line(mount, count, own_shelf=own_shelf))]
    shown = sum(1 for count in counts.values() if count)
    lines = [f"/  the office's documents, by where they are filed (read-only){drafted}", *mounts]
    if drafts:
        lines.append(
            f"{MOUNT_ROOTS['drafts']:<12} this conversation's drafts: written with `write_file`, never evidence"
        )
    if not mounts:
        lines.append("No document of the office is readable in this conversation.")
    lines.append("Next: `ls` a mount, `glob` by name, `grep` for wording, `read_file` to read.")
    return Listing(text="\n".join(lines), files=len(files), folders=shown)


DESCRIPTION_MAX_CHARS = 200


def _described(described: Mapping[str, str] | None, path: str) -> str | None:
    by_fold = {fold(key): text for key, text in (described or {}).items()}
    text = " ".join((by_fold.get(fold(path)) or "").split())
    if not text:
        return None
    return text if len(text) <= DESCRIPTION_MAX_CHARS else f"{text[: DESCRIPTION_MAX_CHARS - 1]}…"


def described_line(text: str) -> str:
    return f"What the office wrote it is for: „{text}“"


def render_folder(
    files: Sequence[EstateFile],
    parsed: EstatePath,
    *,
    abstracts: Mapping[str, Sequence[str]] | None = None,
    described: Mapping[str, str] | None = None,
    in_flight: Sequence[str] = (),
    depth: int = 1,
) -> Listing:
    mount = parsed.mount
    if mount is None:
        return Listing(text=f'No folder "{parsed.path}". `ls("/")` lists the places there are.', error=True)
    asked = "" if mount == "law" else parsed.folder
    folder = stored_folder(files, mount, asked)
    if folder is None:
        return Listing(text=f'No folder "{parsed.path}". `ls("{MOUNT_ROOTS[mount]}")` lists what is there.', error=True)
    selected = in_folder(files, mount, folder)
    root = MOUNT_ROOTS[mount] + (f"{folder}/" if folder else "")
    if depth > 1:
        return _render_tree(selected, root, folder, depth, _with_described(abstracts, described), in_flight)
    subfolders = _subfolders(selected, folder)
    here = sorted(
        (file for file in selected if fold(_relative_folder(file)) == fold(folder)), key=lambda f: fold(f.leaf)
    )
    head = f"{root}  {_count(len(selected), 'document')}"
    if subfolders:
        head += f" in {_count(len(subfolders) + (1 if here else 0), 'folder')}"
    lines = [head]
    if own := _described(described, folder):
        lines.append(f"  {described_line(own)}")
    for about in (abstracts or {}).get(folder, ()):
        lines.append(f"  {about} (folder card; an index, not a source)")
    if not has_real_readme(files, mount, folder):
        lines.append(f"{README:<34} the folder card")
    for name, count in subfolders:
        text = _described(described, f"{folder}/{name}" if folder else name)
        purpose = f" — {described_line(text)}" if text else ""
        lines.append(f"{name + '/':<34} {_count(count, 'document')}{purpose}")
    for file in here[:MAX_LS_FILES]:
        lines.append(_file_line(file))
    left = len(here) - MAX_LS_FILES
    if left > 0:
        lines.append(f"… {_count(left, 'more file')} here, not listed: `glob` by name or `ls` a subfolder.")
    if in_flight:
        lines.append(f"Not listed here: files still being read ({len(in_flight)}).")
    lines.append("Restricted folders are not listed.")
    lines.append("Next: `ls` a folder, `glob` by name, `grep` for wording, `read_file` to read.")
    return Listing(text="\n".join(lines), files=len(selected), folders=len(subfolders))


def _with_described(
    abstracts: Mapping[str, Sequence[str]] | None, described: Mapping[str, str] | None
) -> dict[str, list[str]]:
    merged = {path: list(lines) for path, lines in (abstracts or {}).items()}
    for path in described or {}:
        if text := _described(described, path):
            merged[path] = [described_line(text), *merged.get(path, [])]
    return merged


def _render_tree(
    selected: Sequence[EstateFile],
    root: str,
    folder: str,
    depth: int,
    abstracts: Mapping[str, Sequence[str]],
    in_flight: Sequence[str],
) -> Listing:
    rows = [file.row for file in selected]
    cards = folder_cards(rows, root=folder or None, depth=min(depth, MAX_DEPTH))
    lines = [f"{root}  {_count(len(rows), 'document')}, as folder cards (folder paths below {root.split('/')[1]}/):"]
    for card in cards:
        lines.extend(_card_lines(card, abstracts.get(card.path, ())))
    if in_flight:
        lines.append(f"Not listed here: files still being read ({len(in_flight)}).")
    lines.append("Restricted folders are not listed. " + INDEX_NOTE)
    own = next((card for card in cards if card.path == (folder or "")), None)
    return Listing(text="\n".join(lines), files=len(rows), folders=len(own.subfolders) if own else 0)


def render_readme(
    files: Sequence[EstateFile], parsed: EstatePath, *, abstracts: Mapping[str, Sequence[str]] | None = None
) -> Listing | None:
    mount = parsed.mount
    if mount is None:
        return None
    folder = stored_folder(files, mount, "" if mount == "law" else parsed.folder)
    if folder is None:
        return None
    selected = [file.row for file in in_folder(files, mount, folder)]
    if not selected:
        return None
    cards = [card for card in folder_cards(selected, root=folder or None, depth=1) if card.path == folder]
    if not cards:
        return None
    root = MOUNT_ROOTS[mount] + (f"{folder}/" if folder else "")
    lines = [f"{root}README.md, the folder card: what the folder holds, counted from its files.", ""]
    lines.extend(_card_lines(cards[0], (abstracts or {}).get(folder, ())))
    lines.append("")
    lines.append("A folder card is an index, not a source: never cite it; a key fact is read back from its document.")
    return Listing(text="\n".join(lines), files=cards[0].total, folders=len(cards[0].subfolders))


def render_glob(files: Sequence[EstateFile], pattern: str, path: str | None) -> Listing:
    matched = glob_files(files, pattern, path)
    where = (path or "").rstrip("/") or "every place"
    searched = len(files) if not path else len([f for f in files if fold(f.path).startswith(fold(path.rstrip("/")))])
    if not matched:
        return Listing(
            text=f'No file matches "{pattern}" in {where} ({_count(searched, "file")} searched). '
            "A name says nothing of the content: `grep` for wording, `knowledge_search` for meaning.",
            files=0,
        )
    lines = [f'{_count(len(matched), "file")} match "{pattern}" in {where} ({searched} searched):']
    for file in matched[:MAX_GLOB_FILES]:
        bits = [f"{file.row.page_count} pp"] if file.row.page_count else []
        if file.row.doc_class:
            bits.append(file.row.doc_class)
        lines.append(f"{file.path}   {' · '.join(bits)}".rstrip())
    if len(matched) > MAX_GLOB_FILES:
        lines.append(f"… {len(matched) - MAX_GLOB_FILES} more not shown: narrow the pattern or the path.")
    lines.append(INDEX_NOTE)
    return Listing(text="\n".join(lines), files=len(matched))


def collections_of(files: Sequence[EstateFile]) -> list[str]:
    return sorted({file.row.collection for file in files if file.row.collection})


def abstracts_by_folder(found: Mapping[tuple[str, str], Any]) -> dict[str, list[str]]:
    from knowledge_layer.browse import abstract_lines

    return abstract_lines(found)
