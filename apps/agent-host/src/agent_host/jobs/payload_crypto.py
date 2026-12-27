from __future__ import annotations

import base64
import json
import os
from typing import Any

_ENC_PREFIX = "enc:"


class PayloadKeyError(RuntimeError): ...


def _kek() -> bytes:
    raw = os.environ.get("JOB_PAYLOAD_KEK", "").strip()
    if not raw:
        raise PayloadKeyError("JOB_PAYLOAD_KEK is not set; a research payload never leaves this tier unencrypted")
    try:
        key = base64.b64decode(raw)
    except Exception as exc:  # noqa: BLE001
        raise PayloadKeyError("JOB_PAYLOAD_KEK is not valid base64") from exc
    if len(key) != 32:
        raise PayloadKeyError("JOB_PAYLOAD_KEK must decode to 32 bytes (AES-256)")
    return key


def require_kek() -> None:
    _kek()


def serialize(payload: dict[str, Any]) -> str:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    nonce = os.urandom(12)
    ciphertext = AESGCM(_kek()).encrypt(nonce, json.dumps(payload).encode("utf-8"), None)
    return _ENC_PREFIX + base64.b64encode(nonce + ciphertext).decode("ascii")


def deserialize(stored: str) -> dict[str, Any]:
    if not stored.startswith(_ENC_PREFIX):
        raise PayloadKeyError("the payload is not encrypted; refusing plaintext")
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    blob = base64.b64decode(stored[len(_ENC_PREFIX) :])
    nonce, ciphertext = blob[:12], blob[12:]
    return json.loads(AESGCM(_kek()).decrypt(nonce, ciphertext, None))
