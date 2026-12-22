from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location(
    "website_legal_data", ROOT / "scripts" / "generate" / "website_legal_data.py"
)
assert _spec and _spec.loader
generator = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(generator)


@pytest.mark.parametrize("name", sorted(generator.FILES))
def test_the_committed_file_is_what_the_packs_give(name: str):
    expected = generator.render(generator.FILES[name], generator.pack_records())
    assert (generator.DATA / name).read_text(encoding="utf-8") == expected, "run `task generate` and commit the result"


def test_every_territory_has_every_guideline_in_force_exactly_once():
    data = generator.guideline_editions(generator.pack_records())
    keys = [guideline["key"] for guideline in data["guidelines"]]
    for territory in data["territories"]:
        open_ended = [row["guideline"] for row in territory["bindings"] if row["validTo"] is None]
        assert sorted(open_ended) == keys, territory["name"]


def test_every_edition_in_force_names_its_provision_or_its_source():
    data = generator.guideline_editions(generator.pack_records())
    for territory in data["territories"]:
        assert all(row["url"] for row in territory["bindings"] if row["validTo"] is None), territory["name"]


def test_a_slug_spells_umlauts_out():
    assert generator.slug("Niederösterreich") == "niederoesterreich"


def test_an_issue_label_becomes_a_month():
    assert generator.issue_month("Ausgabe März 2015") == "2015-03"
