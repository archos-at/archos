import base64
import binascii
import json
import os
import sys
from datetime import datetime
from importlib.resources import files  # nosemgrep: python.lang.compatibility.python37.python37-compatibility-importlib2
from pathlib import Path
from typing import Annotated, Literal

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from cryptography.hazmat.primitives.serialization import load_pem_public_key
from pydantic import Field, StringConstraints, ValidationError

from cad_connector.wire import Answer, ReleaseEnvelope

SCHEMA = 1
SIGNATURE_BYTES = 64
DottedVersion = Annotated[str, StringConstraints(pattern=r"^\d{1,9}(\.\d{1,9}){0,5}$")]
BareFileName = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$")]
Sha256 = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
System = Literal["windows", "macos", "linux"]
Keys = dict[str, ec.EllipticCurvePublicKey]
TEST_KEYS = "CAD_CONNECTOR_RELEASE_KEYS"


class NotGenuine(Exception):
    def __init__(self, reason: Literal["key", "signature", "manifest"]) -> None:
        super().__init__(f"The release is not genuine: {reason}.")
        self.reason = reason


class Artifact(Answer):
    kind: Literal["installer", "connector"]
    system: System
    file: BareFileName
    sha256: Sha256
    bytes: int = Field(ge=0)


class Manifest(Answer):
    schema_version: Literal[1] = Field(alias="schema")
    version: DottedVersion
    commit: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{40}$")]
    published_at: datetime
    addon_pipe: int = Field(ge=1)
    artifacts: list[Artifact]

    def artifact(self, kind: str, system: str) -> Artifact | None:
        return next((one for one in self.artifacts if one.kind == kind and one.system == system), None)


def numbers_of(version: str) -> tuple[int, ...]:
    numbers = [int(part) for part in version.split(".")]
    while numbers and numbers[-1] == 0:
        numbers.pop()
    return tuple(numbers)


def is_later(version: str, than: str) -> bool:
    """Part by part, a missing part counting as 0: the build 0.1.0.10 comes after 0.1.0.9 and both after 0.1.0."""
    return numbers_of(version) > numbers_of(than)


def keys_from(pems: dict[str, str]) -> Keys:
    keys: Keys = {}
    for key_id, pem in pems.items():
        key = load_pem_public_key(pem.encode())
        if not isinstance(key, ec.EllipticCurvePublicKey) or not isinstance(key.curve, ec.SECP256R1):
            raise ValueError(f"{key_id} is not a P-256 key.")
        keys[key_id] = key
    return keys


def pinned_keys() -> Keys:
    """The keys built in; a test running from source may name more in a file, a frozen build never."""
    pems = json.loads((files("cad_connector") / "release_keys.json").read_text(encoding="utf-8"))
    if (named := os.environ.get(TEST_KEYS)) and not getattr(sys, "frozen", False):
        pems |= json.loads(Path(named).read_text(encoding="utf-8"))
    return keys_from(pems)


def verified(envelope: ReleaseEnvelope, keys: Keys) -> Manifest:
    key = keys.get(envelope.key_id)
    if key is None:
        raise NotGenuine("key")
    try:
        payload = base64.b64decode(envelope.payload, validate=True)
        signature = base64.b64decode(envelope.signature, validate=True)
    except binascii.Error as error:
        raise NotGenuine("signature") from error
    if len(signature) != SIGNATURE_BYTES:
        raise NotGenuine("signature")
    half = SIGNATURE_BYTES // 2
    der = encode_dss_signature(int.from_bytes(signature[:half]), int.from_bytes(signature[half:]))
    try:
        key.verify(der, payload, ec.ECDSA(hashes.SHA256()))
    except InvalidSignature as error:
        raise NotGenuine("signature") from error
    try:
        return Manifest.model_validate_json(payload)
    except ValidationError as error:
        raise NotGenuine("manifest") from error
