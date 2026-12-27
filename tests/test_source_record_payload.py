from __future__ import annotations

import importlib.util
from pathlib import Path

_SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "reference-data" / "source_record_payload.py"


def _module():
    spec = importlib.util.spec_from_file_location("source_record_payload", _SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_every_payload_is_the_record_it_is_made_from():
    assert _module().main(["--check"]) == 0


def test_a_payload_takes_a_key_no_repository_record_has():
    from public_sources.source import load_sources

    keys = {key for _source, key, _target in _module().PAYLOADS}
    assert keys.isdisjoint(load_sources())


def test_a_payload_carries_the_hosts_that_republish_the_source():
    from public_sources.source import get_source

    module = _module()
    for source_id, key, _target in module.PAYLOADS:
        source = get_source(source_id)
        assert module.door_record(source, key).get("copyHosts", []) == list(source.copy_hosts)
