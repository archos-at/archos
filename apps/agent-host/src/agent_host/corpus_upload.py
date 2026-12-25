import hashlib
import io
import os
import re
import unicodedata
import zipfile
from pathlib import Path

from fastapi import HTTPException
from fastapi import UploadFile
from fastapi import status

MAX_CORPUS_UPLOAD_BYTES = 100 * 1024 * 1024

ZIP_MAGIC = (b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08")


def sanitize_pdf_name(raw: str | None) -> str:
    name = normalised_name(Path(raw or "").name)
    if not name or "\0" in name or not name.lower().endswith(".pdf"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="A .pdf file is required")
    return name


def normalised_name(name: str) -> str:
    return unicodedata.normalize("NFC", name).strip()


_TEXT_NAME = re.compile(r"[a-z0-9][a-z0-9._-]{0,99}-([0-9a-f]{12})\.pdf")


def squats_a_text_name(name: str, content: bytes) -> bool:
    named = _TEXT_NAME.fullmatch(name)
    return named is not None and hashlib.sha256(content).hexdigest()[:12] != named.group(1)


SQUATTED_NAME_REASON = "the name ends in twelve hex digits that are not the sha256 of the file's bytes"


def is_zip_upload(upload: UploadFile, content: bytes) -> bool:
    is_zip = content.startswith(ZIP_MAGIC)
    if is_zip != (upload.filename or "").strip().lower().endswith(".zip"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The file's name and its content disagree: a ZIP archive is named .zip, and nothing else is",
        )
    return is_zip


def is_safe_zip_member(member_name: str, base_dir: Path) -> bool:
    if not member_name or member_name.endswith("/"):
        return False  # directory entry
    if "\0" in member_name or "\\" in member_name or ".." in member_name.split("/"):
        return False
    if Path(member_name).is_absolute() or member_name.startswith("/"):
        return False
    base_resolved = base_dir.resolve()
    try:
        target = (base_dir / member_name).resolve()
    except OSError, ValueError:
        return False
    return target == base_resolved or base_resolved in target.parents


_NAME_IS_UTF8 = 0x800


def _member_name(member: zipfile.ZipInfo) -> str:
    if member.flag_bits & _NAME_IS_UTF8:
        return member.orig_filename
    raw = member.orig_filename.encode("cp437")
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return raw.decode("cp850")


def _open_archive(content: bytes) -> zipfile.ZipFile:
    try:
        archive = zipfile.ZipFile(io.BytesIO(content))
    except zipfile.BadZipFile as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Invalid ZIP archive: {exc}") from exc
    paths = [normalised_name(_member_name(member)) for member in archive.infolist() if not member.is_dir()]
    if len(set(paths)) != len(paths):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="The ZIP holds one member path twice; remove the duplicate"
        )
    return archive


def extract_zip_pdfs(content: bytes) -> tuple[list[tuple[str, bytes]], list[tuple[str, str]]]:
    accepted: list[tuple[str, bytes]] = []
    rejected: list[tuple[str, str]] = []
    seen_names: set[str] = set()
    total_bytes = 0
    base_dir = Path(os.getcwd()) / "__oib_zip_extract__"

    archive = _open_archive(content)
    for member in archive.infolist():
        member_name = _member_name(member)
        if member.is_dir() or member_name.endswith("/"):
            continue
        display = Path(member_name).name or member_name
        if not is_safe_zip_member(member_name, base_dir):
            rejected.append((display, "unsafe name (a NUL, a backslash, absolute or one that leaves the archive)"))
            continue
        if not member_name.lower().endswith(".pdf"):
            rejected.append((display, "not a .pdf"))
            continue
        base_name = normalised_name(member_name.rsplit("/", 1)[-1])
        if base_name in seen_names:
            rejected.append((base_name, "duplicate member name"))
            continue
        if member.file_size == 0:
            rejected.append((base_name, "empty file"))
            continue
        if member.file_size > MAX_CORPUS_UPLOAD_BYTES:
            rejected.append((base_name, f"exceeds {MAX_CORPUS_UPLOAD_BYTES // (1024 * 1024)} MB per-file limit"))
            continue
        if total_bytes + member.file_size > MAX_CORPUS_UPLOAD_BYTES:
            rejected.append((base_name, f"total extracted size exceeds {MAX_CORPUS_UPLOAD_BYTES // (1024 * 1024)} MB"))
            continue
        try:
            data = archive.read(member)
        except Exception as exc:
            rejected.append((base_name, f"could not read member: {exc}"))
            continue
        if squats_a_text_name(base_name, data):
            rejected.append((base_name, SQUATTED_NAME_REASON))
            continue
        seen_names.add(base_name)
        total_bytes += len(data)
        accepted.append((base_name, data))

    return accepted, rejected
