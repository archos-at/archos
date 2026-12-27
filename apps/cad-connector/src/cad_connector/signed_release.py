import base64
import binascii
import json
import re
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from cryptography.hazmat.primitives.serialization import load_der_public_key

PINNED = {
    "cad-release-1": "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEvwTlfWWC9sjtE0zihUsY3iY3sO61"
    "fyNB1Nu0PYhhDu3JJTpOe0Oxkub8FwBNripTRnJg6H1I+uq4tuVYc/R5Zw==",
}
SCHEMA = 1
SIGNATURE_BYTES = 64
LARGEST = 2 << 30
DOTTED = re.compile(r"^[0-9]{1,9}(\.[0-9]{1,9}){0,7}$")
SHA256 = re.compile(r"^[0-9a-fA-F]{64}$")
INSTANT = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?Z$")
BARE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$")
Keys = dict[str, ec.EllipticCurvePublicKey]


class Untrusted(Exception):
    """A release this computer does not believe, for the reason given."""


@dataclass(frozen=True)
class Artifact:
    file: str
    sha256: str
    bytes: int


@dataclass(frozen=True)
class Release:
    version: str
    published_at: datetime
    installer: Artifact


def numbers_of(version: str) -> tuple[int, ...]:
    numbers = [int(part) for part in version.split(".")]
    while numbers and numbers[-1] == 0:
        numbers.pop()
    return tuple(numbers)


def is_later(version: str, than: str) -> bool:
    """Part by part, a missing part counting as 0: 0.1.0.10 comes after 0.1.0.9, and 0.1 is 0.1.0."""
    return numbers_of(version) > numbers_of(than)


def keys_from(encoded: Mapping[str, str]) -> Keys:
    keys: Keys = {}
    for key_id, text in encoded.items():
        key = load_der_public_key(base64.b64decode(text, validate=True))
        if not isinstance(key, ec.EllipticCurvePublicKey) or not isinstance(key.curve, ec.SECP256R1):
            raise ValueError(f"{key_id} is not a P-256 key.")
        keys[key_id] = key
    return keys


def verified(envelope: object, keys: Keys, system: str) -> Release:
    """The release, once its signature by a key in `keys` holds and its manifest names an installer for `system`."""
    if not isinstance(envelope, Mapping) or (key := keys.get(str(envelope.get("keyId")))) is None:
        raise Untrusted("key")
    payload, signature = _decoded(envelope.get("payload")), _decoded(envelope.get("signature"))
    if len(signature) != SIGNATURE_BYTES:
        raise Untrusted("signature")
    half = SIGNATURE_BYTES // 2
    der = encode_dss_signature(int.from_bytes(signature[:half]), int.from_bytes(signature[half:]))
    try:
        key.verify(der, payload, ec.ECDSA(hashes.SHA256()))
    except InvalidSignature as error:
        raise Untrusted("signature") from error
    return _manifest(payload, system)


def _decoded(text: object) -> bytes:
    try:
        return base64.b64decode(str(text), validate=True) if isinstance(text, str) else b""
    except binascii.Error as error:
        raise Untrusted("signature") from error


def _manifest(payload: bytes, system: str) -> Release:
    try:
        said = json.loads(payload)
    except ValueError as error:
        raise Untrusted("manifest") from error
    if not isinstance(said, dict) or said.get("schema") != SCHEMA:
        raise Untrusted("manifest")
    version, published = said.get("version"), said.get("publishedAt")
    if not isinstance(version, str) or not DOTTED.match(version):
        raise Untrusted("manifest")
    if not isinstance(published, str) or not INSTANT.match(published):
        raise Untrusted("manifest")
    artifacts = said.get("artifacts") if isinstance(said.get("artifacts"), list) else []
    wanted = ("installer", system)
    found = [one for one in artifacts if isinstance(one, dict) and (one.get("kind"), one.get("system")) == wanted]
    if not found:
        raise Untrusted("manifest")
    published_at = datetime.fromisoformat(published.replace("Z", "+00:00")).astimezone(UTC)
    return Release(version, published_at, _artifact(found[0]))


def _artifact(said: dict) -> Artifact:
    file, sha256, size = said.get("file"), said.get("sha256"), said.get("bytes")
    if not isinstance(file, str) or not BARE_NAME.match(file) or file.strip(".") == "":
        raise Untrusted("manifest")
    if not isinstance(sha256, str) or not SHA256.match(sha256):
        raise Untrusted("manifest")
    if isinstance(size, bool) or not isinstance(size, int) or not 0 < size <= LARGEST:
        raise Untrusted("manifest")
    return Artifact(file, sha256.lower(), size)
