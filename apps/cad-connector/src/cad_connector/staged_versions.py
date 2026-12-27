import json
import logging
import shutil
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from cad_connector.machine_files import data_folder, write_whole
from cad_connector.release import is_later, numbers_of
from cad_connector.update_outbox import moment

log = logging.getLogger(__name__)
VERSIONS, PARTIAL, VERIFIED, BAD = "versions", ".partial", "verified.json", "bad"
PROGRAM_FOLDER = "cad-connector"
BUILD_NUMBER = ("_internal", "cad_connector", "build_number")
KEPT_HEALTHY = 2
BadReason = Literal["no_status", "exits", "withdrawn"]


def program_name() -> str:
    return "cad-connector.exe" if sys.platform == "win32" else "cad-connector"


@dataclass(frozen=True)
class Staged:
    version: str
    folder: Path
    sha256: str
    addon_pipe: int
    verified_at: float


@dataclass(frozen=True)
class BadMark:
    version: str
    reason: str
    at: str
    told: bool


def _is_version(name: str) -> bool:
    return all(part.isascii() and part.isdigit() for part in name.split("."))


class StagedVersions:
    """`<data folder>/versions/<version>`: connectors staged by the connector itself, which the add-on starts."""

    def __init__(self, root: Path | None = None) -> None:
        self.root = root if root is not None else data_folder() / VERSIONS

    def folders(self) -> list[Path]:
        if not self.root.is_dir():
            return []
        return sorted(
            (one for one in self.root.iterdir() if one.is_dir() and _is_version(one.name)),
            key=lambda one: numbers_of(one.name),
            reverse=True,
        )

    def healthy(self) -> list[Staged]:
        found = []
        for folder in self.folders():
            if (folder / BAD).exists():
                continue
            try:
                said = json.loads((folder / VERIFIED).read_text(encoding="utf-8"))
                staged = Staged(
                    said["version"], folder, said["sha256"], int(said["addonPipe"]), (folder / VERIFIED).stat().st_mtime
                )
            except (OSError, ValueError, KeyError, TypeError):
                continue
            if staged.version == folder.name:
                found.append(staged)
        return found

    def is_bad(self, version: str) -> bool:
        return (self.root / version / BAD).exists()

    def bad_marks(self) -> list[BadMark]:
        marks = []
        for folder in self.folders():
            try:
                said = json.loads((folder / BAD).read_text(encoding="utf-8"))
                marks.append(
                    BadMark(folder.name, str(said["reason"]), str(said["markedAt"]), bool(said.get("told", False)))
                )
            except FileNotFoundError:
                continue
            except (OSError, ValueError, KeyError, TypeError):
                marks.append(BadMark(folder.name, "unreadable", moment(), False))
        return marks

    def mark_bad(self, version: str, reason: BadReason) -> None:
        folder = self.root / version
        folder.mkdir(parents=True, exist_ok=True)
        write_whole(folder / BAD, json.dumps({"reason": reason, "markedAt": moment(), "told": reason == "withdrawn"}))

    def mark_told(self, mark: BadMark) -> None:
        write_whole(
            self.root / mark.version / BAD, json.dumps({"reason": mark.reason, "markedAt": mark.at, "told": True})
        )

    def partial_for(self, version: str) -> Path:
        partial = self.root / f"{version}{PARTIAL}"
        partial.mkdir(parents=True, exist_ok=True)
        return partial

    def finish(self, partial: Path, version: str, sha256: str, addon_pipe: int) -> Staged:
        """verified.json is written last, then the folder takes its name in one step."""
        write_whole(partial / VERIFIED, json.dumps({"version": version, "sha256": sha256, "addonPipe": addon_pipe}))
        target = self.root / version
        shutil.rmtree(target, ignore_errors=True)
        partial.rename(target)
        return next(one for one in self.healthy() if one.version == version)

    def running_folder(self, program: Path | None = None) -> Path | None:
        resolved = (program or Path(sys.executable)).resolve()
        root = self.root.resolve()
        return next((one for one in resolved.parents if one.parent == root and _is_version(one.name)), None)

    def prune(self, running_version: str, running_folder: Path | None) -> None:
        """Keeps the two newest healthy versions not older than this one, and of a bad version only its mark."""
        healthy = self.healthy()
        current = [one for one in healthy if one.folder == running_folder or not is_later(running_version, one.version)]
        kept = {one.folder for one in current[:KEPT_HEALTHY]} | ({running_folder} if running_folder else set())
        for one in healthy:
            if one.folder not in kept:
                self._remove(one.folder)
        for folder in self.folders():
            if (folder / BAD).exists() and folder != running_folder:
                for inside in folder.iterdir():
                    if inside.name != BAD:
                        self._remove(inside)
        for leftover in self.root.glob(f"*{PARTIAL}") if self.root.is_dir() else ():
            if not is_later(leftover.name.removesuffix(PARTIAL), running_version):
                self._remove(leftover)

    def remove_up_to(self, version: str, running_folder: Path | None) -> None:
        for one in self.healthy():
            if not is_later(one.version, version) and one.folder != running_folder:
                self._remove(one.folder)

    @staticmethod
    def _remove(path: Path) -> None:
        if path.is_dir() and not path.is_symlink():
            shutil.rmtree(path, ignore_errors=True)
        else:
            path.unlink(missing_ok=True)
        if path.exists():
            log.info("%s is still in use and stays until the next start.", path.name)
