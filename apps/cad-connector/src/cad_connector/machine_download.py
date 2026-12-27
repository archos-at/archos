import hashlib
import os
import ssl
import uuid
from pathlib import Path
from urllib.parse import urljoin, urlsplit

import httpx
import truststore

from cad_connector.product import CONNECTOR_VERSION
from cad_connector.signed_release import Artifact

MOST_REDIRECTS = 5
CHUNK = 1 << 16
TIMEOUT_SECONDS = 120


class NotTaken(Exception):
    """A download that did not bring exactly the file the signed release names."""

    def __init__(self, reason: str, detail: str) -> None:
        super().__init__(f"{reason}: {detail}")
        self.reason = reason


def matches(path: Path, expected: Artifact) -> bool:
    try:
        if path.stat().st_size != expected.bytes:
            return False
        with path.open("rb") as file:
            return hashlib.file_digest(file, "sha256").hexdigest() == expected.sha256
    except OSError:
        return False


def fetch(address: str, expected: Artifact, folder: Path, suffix: str) -> Path:
    """The file at `address`, over https only, kept under its checksum so a later run takes it without a download."""
    kept = folder / f"{expected.sha256}{suffix}"
    if matches(kept, expected):
        return kept
    partial = folder / f"{uuid.uuid4().hex}.partial"
    try:
        _download(address, expected, partial)
        if not matches(partial, expected):
            raise NotTaken("checksum", "the file differs from the release")
        partial.replace(kept)
        return kept
    finally:
        partial.unlink(missing_ok=True)


def clean(folder: Path, wanted: Path | None) -> None:
    for one in folder.iterdir() if folder.is_dir() else ():
        if one != wanted and one.is_file() and not one.is_symlink():
            one.unlink(missing_ok=True)


def _download(address: str, expected: Artifact, partial: Path) -> None:
    context = truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    headers = {"User-Agent": f"cad-connector-updater/{CONNECTOR_VERSION}"}
    with httpx.Client(verify=context, timeout=TIMEOUT_SECONDS, follow_redirects=False, headers=headers) as client:
        for _ in range(MOST_REDIRECTS + 1):
            moved_to = _one_hop(client, address, expected, partial)
            if moved_to is None:
                return
            address = moved_to
    raise NotTaken("download", "too many redirects")


def _one_hop(client: httpx.Client, address: str, expected: Artifact, partial: Path) -> str | None:
    """Writes the file, or names where it moved to: a redirect is followed only to https without credentials."""
    parts = urlsplit(address)
    if parts.scheme != "https" or parts.username or parts.password:
        raise NotTaken("download", "only https without credentials")
    try:
        with client.stream("GET", address) as response:
            if response.is_redirect and "location" in response.headers:
                return urljoin(address, response.headers["location"])
            if response.status_code != 200:
                raise NotTaken("download", f"status {response.status_code}")
            _write(response, expected, partial)
            return None
    except httpx.HTTPError as error:
        raise NotTaken("download", type(error).__name__) from error


def _write(response: httpx.Response, expected: Artifact, partial: Path) -> None:
    descriptor = os.open(partial, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0), 0o600)
    written = 0
    with os.fdopen(descriptor, "wb") as file:
        for chunk in response.iter_bytes(CHUNK):
            written += len(chunk)
            if written > expected.bytes:
                raise NotTaken("size", "larger than the release says")
            file.write(chunk)
    if written != expected.bytes:
        raise NotTaken("size", "smaller than the release says")
