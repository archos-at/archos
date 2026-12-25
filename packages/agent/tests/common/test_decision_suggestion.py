import pytest

from agent.common import decision_suggestion as suggestion
from agent.common.decisions import Decision

HAUSTECHNIK = suggestion.Folder("Haustechnik", ("Lüftungsgerät kommt in den Keller.",))
KOSTEN = suggestion.Folder("Kosten", ("Zuschlag Baumeister an Huber Bau.",))


@pytest.fixture
def asked(monkeypatch):
    calls = {"folder": ("1", 0.95), "conflicts": {}, "states": [], "questions": [], "offices": set()}

    async def decide(state, questions, *, slot, timeout, organization_id, may_open_breaker):
        assert may_open_breaker is False
        calls["states"].append(state)
        calls["questions"].append(questions)
        calls["offices"].add(organization_id)
        if slot == suggestion.SLOT_FOLDER:
            if calls["folder"] is None:
                return None
            chosen, sure = calls["folder"]
            return Decision(answers={"folder": {"type": "choice", "choice": chosen, "probabilities": {chosen: sure}}})
        if calls["conflicts"] is None:
            return None
        said = {key: calls["conflicts"].get(text, 0.05) for key, text in state["holds"].items()}
        return Decision(answers={key: {"type": "noul", "noul": value} for key, value in said.items()})

    monkeypatch.setattr(suggestion.decisions, "decide", decide)
    return calls


def _held(*statements):
    return [suggestion.Held(f"d{place}", text) for place, text in enumerate(statements)]


async def test_it_names_the_folder_and_what_can_no_longer_hold_likeliest_first(asked):
    asked["conflicts"] = {"Gasheizung": 0.7, "Heizung über Wärmepumpe": 0.9, "Lüftung im Keller": 0.3}
    held = _held("Gasheizung", "Lüftung im Keller", "Heizung über Wärmepumpe")
    found = await suggestion.suggest("Wir gehen auf Fernwärme", [HAUSTECHNIK, KOSTEN], held, organization_id="org")
    assert found == suggestion.Suggestion(folder="Haustechnik", conflicts=("d2", "d0"))
    assert asked["offices"] == {"org"}
    options = asked["questions"][0]["folder"]["criteria"]
    assert options["1"] == "Haustechnik, with for example: Lüftungsgerät kommt in den Keller."
    assert list(options) == ["1", "2", suggestion.NO_FOLDER]


@pytest.mark.parametrize("chosen", [("1", 0.6), (suggestion.NO_FOLDER, 0.99), ("7", 0.99), None])
async def test_an_unsure_unknown_or_missing_folder_is_not_guessed(asked, chosen):
    asked["folder"] = chosen
    assert (
        await suggestion.suggest("Baubeginn im März", [HAUSTECHNIK], [], organization_id=None)
        == suggestion.Suggestion()
    )


async def test_many_are_asked_in_batches_and_each_answer_finds_its_decision(asked):
    statements = [f"Entscheidung {place}" for place in range(suggestion.BATCH * 2 + 3)]
    asked["conflicts"] = {statements[-1]: 0.8}
    found = await suggestion.suggest("Neu", [], _held(*statements), organization_id=None)
    assert found.conflicts == (f"d{len(statements) - 1}",)
    assert [len(state["holds"]) for state in asked["states"]] == [suggestion.BATCH, suggestion.BATCH, 3]


async def test_a_model_that_does_not_answer_suggests_nothing(asked):
    asked["folder"] = asked["conflicts"] = None
    held = _held("Heizung über Wärmepumpe")
    assert await suggestion.suggest("Fernwärme", [HAUSTECHNIK], held, organization_id=None) == suggestion.Suggestion()
