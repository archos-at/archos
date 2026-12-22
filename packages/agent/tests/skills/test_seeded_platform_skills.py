from __future__ import annotations

import pytest
from agent_testing.seeded_skill_rows import DRIZZLE_DIR
from agent_testing.seeded_skill_rows import SEEDS

SEED_IDS = [tag for tag, _ in SEEDS]


@pytest.mark.parametrize(("tag", "row"), SEEDS, ids=SEED_IDS)
def test_every_seed_has_a_matching_down_migration(tag: str, row: dict[str, str]):
    down = DRIZZLE_DIR / f"{tag}.down.sql"
    assert down.exists(), f"{tag} seeds a row with no .down.sql to remove it"
    text = down.read_text(encoding="utf-8")
    assert f"'{row['name']}'" in text
    assert "'system'" in text


def test_the_answer_envelope_replaces_the_envelope_cards():
    from agent.cards.catalog import model_facing_card_types
    from agent.cards.catalog import render_card_catalog
    from agent.cards.retired_cards import RETIRED_CARD_TYPES
    from agent.cards.retired_cards import retired_refusal

    envelope_twins = {"summary", "verdict_header", "key_takeaways", "callout"}
    assert envelope_twins <= RETIRED_CARD_TYPES
    assert model_facing_card_types().isdisjoint(RETIRED_CARD_TYPES)
    catalog = render_card_catalog()
    for card_type in ("verdict_header", "key_takeaways", "callout"):
        assert f'"{card_type}"' not in catalog
    for card_type in envelope_twins:
        assert "answer_json" not in retired_refusal(card_type)
        assert "no longer exists" in retired_refusal(card_type)
