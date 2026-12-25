from __future__ import annotations

import json
from pathlib import Path

from agent.common.licensed_text import LICENCE_CLASSES

FIXTURE = Path(__file__).resolve().parents[3] / "apps/workspace/tests/fixtures/base-knowledge.schema.json"


def test_the_licence_classes_a_passage_is_read_by_are_the_records_own():
    defs = json.loads(FIXTURE.read_text(encoding="utf-8"))["$defs"]
    assert sorted(LICENCE_CLASSES) == sorted(defs["knowledge_manifestation_revisions.licence_class"]["enum"])
