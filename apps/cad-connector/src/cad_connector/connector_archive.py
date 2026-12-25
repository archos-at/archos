import platform
import posixpath
import shutil
import stat
import sys
import zipfile
from pathlib import Path, PurePosixPath

from cad_connector.staged_versions import BUILD_NUMBER, PROGRAM_FOLDER, program_name

MOST_ENTRIES = 50_000
MOST_UNPACKED_BYTES = 4 * 1024**3
PROCESSORS = {"arm64": "arm64", "aarch64": "arm64", "x86_64": "x86_64", "amd64": "x86_64"}


class Unpackable(Exception):
    pass


def this_processor() -> str:
    return PROCESSORS.get(platform.machine().lower(), platform.machine().lower())


def folder_in_archive(system: str, processor: str) -> PurePosixPath:
    return PurePosixPath(processor, PROGRAM_FOLDER) if system == "macos" else PurePosixPath(PROGRAM_FOLDER)


def unpack_connector(archive: Path, into: Path, folder: PurePosixPath, build: int) -> Path:
    """Unpacks `folder` of the archive into `into/cad-connector` and answers its program, refusing what leaves it."""
    target = into / PROGRAM_FOLDER
    try:
        with zipfile.ZipFile(archive) as packed:
            entries = packed.infolist()
            if len(entries) > MOST_ENTRIES or sum(one.file_size for one in entries) > MOST_UNPACKED_BYTES:
                raise Unpackable("The archive holds too much.")
            for entry in entries:
                _unpack_entry(packed, entry, folder, target)
    except (zipfile.BadZipFile, OSError, UnicodeDecodeError) as error:
        raise Unpackable(f"The archive cannot be unpacked ({type(error).__name__}).") from error
    program = target / program_name()
    if not program.is_file():
        raise Unpackable("The archive holds no connector for this computer.")
    if _build_number(target) != build:
        raise Unpackable("The connector in the archive is of another build.")
    return program


def _unpack_entry(packed: zipfile.ZipFile, entry: zipfile.ZipInfo, folder: PurePosixPath, target: Path) -> None:
    name = PurePosixPath(entry.filename)
    if "\\" in entry.filename or name.is_absolute() or ".." in name.parts:
        raise Unpackable("An entry of the archive leaves its folder.")
    if name == folder or not name.is_relative_to(folder):
        return
    inside = name.relative_to(folder)
    path = target.joinpath(*inside.parts)
    mode = entry.external_attr >> 16
    if entry.is_dir():
        path.mkdir(parents=True, exist_ok=True)
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    if stat.S_ISLNK(mode):
        _link(packed.read(entry).decode(), inside, path)
        return
    with packed.open(entry) as source, path.open("wb") as sink:
        shutil.copyfileobj(source, sink)
    if sys.platform != "win32" and mode:
        path.chmod(stat.S_IMODE(mode) & 0o755)


def _link(pointed: str, inside: PurePosixPath, path: Path) -> None:
    landing = posixpath.normpath(posixpath.join(str(inside.parent), pointed))
    if sys.platform == "win32" or posixpath.isabs(pointed) or landing == ".." or landing.startswith("../"):
        raise Unpackable("A link in the archive points outside it.")
    path.symlink_to(pointed)


def _build_number(target: Path) -> int | None:
    try:
        return int(target.joinpath(*BUILD_NUMBER).read_text(encoding="utf-8").strip())
    except (OSError, ValueError):
        return None
