from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from agent.knowledge.law_lookup.address import parse_address
from agent.knowledge.law_lookup.source import law_source

ROOT = Path(__file__).resolve().parents[5]
FIXTURE = ROOT / "tests" / "fixtures" / "base-knowledge" / "turn_law_austria.json"
COMPANIONS = ROOT / "configs" / "knowledge-packs" / "at-companion-documents.json"
ROUTE_ADDRESS = re.compile(r"route address „([^“]+)“")
SECTION = re.compile(r"§\s*(\d+[a-z]?)")


def _route_addresses() -> list[str]:
    turns = json.loads(FIXTURE.read_text(encoding="utf-8"))
    texts = (turn["knowledgeContext"].get("text") or "" for turn in turns.values())
    return sorted({address for text in texts for address in ROUTE_ADDRESS.findall(text)})


def _proposed_addresses() -> list[str]:
    return sorted({record["provision"] for record in json.loads(COMPANIONS.read_text(encoding="utf-8"))["records"]})


ADDRESSES = _route_addresses() + _proposed_addresses()


@pytest.mark.parametrize("address", ADDRESSES)
def test_a_route_address_is_an_instrument_law_lookup_reads_without_guessing(address: str) -> None:
    parsed = parse_address("Welche Ausgabe ist hier verbindlich?", address, "", law_source("at-ris"))

    assert parsed.law, f"{address!r} names no law"
    section = SECTION.search(address)
    assert (parsed.kind, parsed.number) == (("§", section.group(1)) if section else ("", ""))
