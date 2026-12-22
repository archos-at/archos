from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from agent.common.estate_paths import MOUNT_ROOTS
from agent.common.estate_paths import EstatePath
from knowledge_layer.browse import fold
from knowledge_layer.browse import names_of
from knowledge_layer.browse import namesakes_left_out

from .files import EstateFile
from .files import no_such_file
from .glob import glob_files
from .glob import resolve_in


@dataclass(frozen=True)
class Narrowing:
    files: dict[str, list[EstateFile]]
    left_out: list[str]

    def names(self, collection: str) -> list[str]:
        return names_of([file.row for file in self.files.get(collection, ())])

    def holds(self, file: EstateFile) -> bool:
        return any(chosen.row.key == file.row.key for chosen in self.files.get(file.row.collection, ()))


class FilesByDocument:
    def __init__(self, files: Sequence[EstateFile]) -> None:
        self._by_id = {(file.row.collection, file.row.document_id): file for file in files if file.row.document_id}
        self._named: dict[tuple[str, str], list[EstateFile]] = {}
        for file in files:
            self._named.setdefault((file.row.collection, file.row.file_name), []).append(file)

    def of(self, collection: str, document_id: str | None, file_name: str) -> EstateFile | None:
        if document_id and (file := self._by_id.get((collection, document_id))) is not None:
            return file
        named = self._named.get((collection, file_name), [])
        return named[0] if len(named) == 1 else None


def _in_folder(files: Sequence[EstateFile], parsed: EstatePath) -> list[EstateFile]:
    folder = fold(parsed.folder)
    return [
        file
        for file in files
        if file.mount == parsed.mount
        and (fold(file.row.folder) == folder or fold(file.row.folder).startswith(folder + "/"))
    ]


def _limited(
    searchable: Sequence[EstateFile], listable: Sequence[EstateFile], parsed: EstatePath
) -> tuple[list[EstateFile] | None, str]:
    if parsed.mount is None:
        return None, ""
    if parsed.leaf is not None:
        resolution = resolve_in(listable, parsed)
        if resolution.file is None:
            return None, resolution.question or no_such_file(parsed.path)
        return [resolution.file], ""
    if not parsed.folder:
        return None, ""
    files = _in_folder(searchable, parsed)
    if all(file.restricted for file in files):
        return None, f'No folder "{parsed.path}". `ls("{MOUNT_ROOTS[parsed.mount]}")` lists what is there.'
    return files, ""


def narrowing(
    searchable: Sequence[EstateFile], listable: Sequence[EstateFile], parsed: EstatePath | None, glob: str | None
) -> tuple[Narrowing | None, str]:
    limited, refusal = _limited(searchable, listable, parsed) if parsed is not None else (None, "")
    if refusal or (limited is None and not glob):
        return None, refusal
    files = list(searchable) if limited is None else limited
    if glob:
        files = glob_files(files, glob, None)
    by_collection: dict[str, list[EstateFile]] = {}
    for file in files:
        by_collection.setdefault(file.row.collection, []).append(file)
    left_out = namesakes_left_out([file.row for file in searchable], [file.row for file in files])
    return Narrowing(by_collection, left_out), ""


def searched_files_of(
    listable: Sequence[EstateFile], parsed: EstatePath | None, narrowed: Narrowing | None
) -> list[EstateFile]:
    mount = parsed.mount if parsed is not None else None
    return [
        file
        for file in listable
        if (mount is None or file.mount == mount) and (narrowed is None or narrowed.holds(file))
    ]
