from __future__ import annotations

from knowledge_layer.read_passage.models import ReadPassageInput
from knowledge_layer.read_passage.ranges import _MAX_RANGE_PAGES

SAID_BY_THEIR_NAME = {"page", "shelf", "conclusion"}

FIELDS = ReadPassageInput.model_json_schema()["properties"]


def test_every_field_whose_name_does_not_say_it_says_what_it_takes() -> None:
    assert {name for name, field in FIELDS.items() if not field.get("description")} == SAID_BY_THEIR_NAME


def test_the_range_a_read_takes_is_the_range_it_names() -> None:
    assert f"at most {_MAX_RANGE_PAGES} pages" in FIELDS["pages"]["description"]
