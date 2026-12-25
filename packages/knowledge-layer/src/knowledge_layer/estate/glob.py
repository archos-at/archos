from __future__ import annotations

import difflib
from collections.abc import Sequence
from dataclasses import replace

from agent.common.estate_paths import ESTATE_MOUNTS
from agent.common.estate_paths import MOUNT_ROOTS
from agent.common.estate_paths import EstatePath
from agent.common.estate_paths import PathRefused
from agent.common.estate_paths import file_name_candidates
from agent.common.estate_paths import parse_estate_path
from agent.common.version_ref import VersionSelector
from agent.common.version_ref import split_version
from knowledge_layer.browse import fold

from .constants import MAX_SUGGESTIONS
from .constants import SUGGESTION_CUTOFF
from .files import EstateFile
from .files import Resolution


def _names_of(file: EstateFile) -> set[str]:
    names = {fold(file.leaf), fold(file.row.file_name), fold(file.row.file_name.rsplit("/", 1)[-1])}
    if file.row.display_title:
        names.add(fold(file.row.display_title))
    return names


def resolve_in(files: Sequence[EstateFile], parsed: EstatePath) -> Resolution:
    if parsed.mount is None or parsed.leaf is None:
        return Resolution(file=None)
    wanted = {fold(name) for name in file_name_candidates(parsed.leaf)} | {fold(parsed.leaf)}
    in_mount = [file for file in files if file.mount == parsed.mount]
    matches = [file for file in in_mount if _names_of(file) & wanted]
    folder = fold(parsed.folder)
    same_folder = [file for file in matches if parsed.mount == "law" or fold(file.row.folder) == folder]
    listable = [file for file in matches if not file.restricted]
    if not same_folder and len(listable) > 1:
        return Resolution(file=None, question=_which_of(parsed, listable))
    chosen = (same_folder or listable or [None])[0]
    if chosen is None:
        return Resolution(file=None, suggestions=_suggestions(in_mount, parsed))
    note = ""
    if parsed.mount != "law" and fold(chosen.row.folder) != folder and folder:
        note = f"Moved: {parsed.path} is now {chosen.path}."
    return Resolution(file=chosen, note=note)


def resolve_versioned(files: Sequence[EstateFile], parsed: EstatePath) -> tuple[Resolution, VersionSelector | None]:
    """`Plan.pdf@v3` names version 3 of Plan.pdf, unless a file is literally called `Plan.pdf@v3`."""
    resolution = resolve_in(files, parsed)
    if resolution.file is not None or resolution.question or parsed.leaf is None:
        return resolution, None
    leaf, version = split_version(parsed.leaf)
    if version is None:
        return resolution, None
    bare = replace(parsed, leaf=leaf, path=parsed.path[: len(parsed.path) - len(parsed.leaf)] + leaf)
    return resolve_in(files, bare), version


def limited_to(files: Sequence[EstateFile], path: str) -> EstatePath:
    folder = parse_estate_path(path, directory=True)
    if folder.mount is None or not folder.folders or path.strip().endswith("/"):
        return folder
    wanted = fold(folder.folder)
    if any(file.mount == folder.mount and f"{fold(file.row.folder)}/".startswith(f"{wanted}/") for file in files):
        return folder
    document = parse_estate_path(path)
    resolution, _version = resolve_versioned([file for file in files if not file.restricted], document)
    return document if resolution.file is not None or resolution.question else folder


def _which_of(parsed: EstatePath, candidates: Sequence[EstateFile]) -> str:
    shown = sorted(file.path for file in candidates)[:MAX_SUGGESTIONS]
    paths = "\n".join(f"- {path}" for path in shown)
    return (
        f'No file "{parsed.path}", and {len(candidates)} files in other folders carry its name:\n{paths}\n'
        "Read the one you mean by its full path."
    )


def _suggestions(files: Sequence[EstateFile], parsed: EstatePath) -> list[str]:
    wanted = fold(parsed.leaf or "")
    scored: list[tuple[float, str]] = []
    for file in files:
        if file.restricted:
            continue
        ratio = difflib.SequenceMatcher(None, wanted, fold(file.leaf)).ratio()
        if ratio >= SUGGESTION_CUTOFF:
            scored.append((ratio, file.path))
    scored.sort(key=lambda item: (-item[0], item[1]))
    return [path for _ratio, path in scored[:MAX_SUGGESTIONS]]


def children(files: Sequence[EstateFile], path: str | None) -> list[str]:
    try:
        parsed = parse_estate_path(path, directory=True)
    except PathRefused:
        return []
    if parsed.mount is None:
        return [MOUNT_ROOTS[mount] for mount in ESTATE_MOUNTS if any(file.mount == mount for file in files)]
    prefix = parsed.path if parsed.path.endswith("/") else parsed.path + "/"
    out: set[str] = set()
    for file in files:
        if file.mount != parsed.mount or not fold(file.path).startswith(fold(prefix)):
            continue
        rest = file.path[len(prefix) :]
        head, _, tail = rest.partition("/")
        out.add(prefix + head + ("/" if tail else ""))
    return sorted(out)


def _glob_flags() -> int:
    from wcmatch import glob as wcglob

    return wcglob.GLOBSTAR | wcglob.BRACE | wcglob.DOTGLOB


def files_below(files: Sequence[EstateFile], path: str | None) -> tuple[list[EstateFile], str]:
    if not path:
        return list(files), ""
    try:
        root = limited_to(files, path)
    except PathRefused:
        return [], ""
    if root.leaf is not None:
        named = resolve_versioned(files, root)[0].file
        files = [named] if named is not None else []
        root = parse_estate_path(root.path.rsplit("/", 1)[0], directory=True)
    prefix = "" if root.path == "/" else fold(root.path)
    return [file for file in files if fold(file.path).startswith(prefix)], prefix


def glob_files(files: Sequence[EstateFile], pattern: str, path: str | None = None) -> list[EstateFile]:
    from wcmatch import glob as wcglob

    wanted = fold((pattern or "").strip())
    if not wanted:
        return []
    searched, prefix = files_below(files, path)
    flags = _glob_flags()
    out: list[EstateFile] = []
    for file in searched:
        full = fold(file.path)
        names = {fold(file.leaf), fold(file.row.file_name.rsplit("/", 1)[-1])}
        stem = full[: -len(fold(file.leaf))]
        if "/" not in wanted:
            candidates = names
        elif wanted.startswith("/"):
            candidates = {stem + name for name in names}
        else:
            relative_stem = stem[len(prefix) :] if prefix else stem.lstrip("/")
            candidates = {relative_stem + name for name in names}
        if any(wcglob.globmatch(candidate, wanted, flags=flags) for candidate in candidates):
            out.append(file)
    return sorted(out, key=lambda file: file.path)
