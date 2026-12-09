from __future__ import annotations

from pathlib import Path

import pytest
import yaml

COMPOSE_DIR = Path(__file__).resolve().parents[1] / "deploy" / "compose"


def _init_command(name: str) -> str:
    service = yaml.safe_load((COMPOSE_DIR / name).read_text())["services"]["seaweedfs-init"]
    return " ".join(service["command"])


@pytest.mark.parametrize("name", ["docker-compose.yaml"])
def test_the_init_waits_for_the_master_to_list_the_filer_before_creating_buckets(name):
    command = _init_command(name)
    wait = command.index("echo 'cluster.ps'")
    assert "until" in command[:wait]
    assert wait < command.index("s3.bucket.create")


@pytest.mark.parametrize("name", ["docker-compose.yaml"])
def test_the_init_checks_the_listing_for_whole_bucket_names(name):
    command = _init_command(name)
    assert "s3.bucket.list" in command
    assert "[[:space:]]" in command[command.index("s3.bucket.list") :]
    assert "grep -q grid-documents" not in command
    assert 'grep -q "$$b"' not in command


AGENT_TIER = ("chat", "api", "agent-worker", "folder-cards-worker")


def _settings(service: dict) -> set[str]:
    environment = service.get("environment") or {}
    if isinstance(environment, dict):
        return set(environment)
    return {entry.split("=", 1)[0] for entry in environment}


def test_the_agent_tier_reads_files_from_the_file_service_and_holds_no_object_store_key():
    services = yaml.safe_load((COMPOSE_DIR / "docker-compose.yaml").read_text())["services"]

    for name in AGENT_TIER:
        settings = _settings(services[name])
        assert "FILES_URL" in settings, name
        object_store = {s for s in settings if s.startswith("SEAWEED_")}
        assert object_store == {"SEAWEED_ENDPOINT", "SEAWEED_PUBLIC_ENDPOINT"}, name


def test_the_object_store_has_no_identity_for_the_agent_tier():
    store = yaml.safe_load((COMPOSE_DIR / "docker-compose.yaml").read_text())["services"]["seaweedfs"]

    assert not {s for s in _settings(store) if "READONLY" in s}
    assert "backend-read" not in " ".join(store["command"])
