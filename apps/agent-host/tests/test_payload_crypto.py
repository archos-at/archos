from __future__ import annotations

import base64
import os

import pytest

from agent_host.jobs import payload_crypto

_PAYLOAD = {"auth_token": "secret-bearer", "input_text": "hi", "usage_context": {"organization_id": "org"}}


def test_nothing_is_written_without_a_key(monkeypatch):
    monkeypatch.delenv("JOB_PAYLOAD_KEK", raising=False)
    with pytest.raises(payload_crypto.PayloadKeyError):
        payload_crypto.serialize(_PAYLOAD)


def test_encrypted_roundtrip_with_kek(monkeypatch):
    monkeypatch.setenv("JOB_PAYLOAD_KEK", base64.b64encode(os.urandom(32)).decode())
    stored = payload_crypto.serialize(_PAYLOAD)
    assert stored.startswith("enc:")
    assert "secret-bearer" not in stored  # token not present in ciphertext
    assert payload_crypto.deserialize(stored) == _PAYLOAD


def test_encrypted_payload_unreadable_without_key(monkeypatch):
    monkeypatch.setenv("JOB_PAYLOAD_KEK", base64.b64encode(os.urandom(32)).decode())
    stored = payload_crypto.serialize(_PAYLOAD)
    monkeypatch.delenv("JOB_PAYLOAD_KEK", raising=False)
    with pytest.raises(payload_crypto.PayloadKeyError):
        payload_crypto.deserialize(stored)


def test_invalid_kek_length_rejected(monkeypatch):
    monkeypatch.setenv("JOB_PAYLOAD_KEK", base64.b64encode(os.urandom(16)).decode())
    with pytest.raises(payload_crypto.PayloadKeyError):
        payload_crypto.serialize(_PAYLOAD)


@pytest.mark.parametrize("stored", ['{"input_text": "x"}', "json:eyJpbnB1dF90ZXh0IjogIngifQ=="])
def test_a_payload_that_is_not_encrypted_is_refused(stored):
    with pytest.raises(payload_crypto.PayloadKeyError):
        payload_crypto.deserialize(stored)
