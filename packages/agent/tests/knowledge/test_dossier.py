from __future__ import annotations

from typing import Any

from agent.knowledge import dossier as d


def _record(**overrides: Any) -> dict[str, Any]:
    reply = {
        "document_type": "building_description",
        "title": "Baubeschreibung Hubergasse 14",
        "summary": "Baubeschreibung einer Wohnhausanlage mit vier oberirdischen Geschossen in Holzrahmenbauweise.",
        "parties": [{"role": "client", "name": "  Huber Wohnbau GmbH "}],
        "dates": [{"kind": "issued", "date": "2025-03-12"}],
        "place": {"address": "Hubergasse 14", "municipality": "Wien", "state": None},
        "facts": [
            {
                "key": "storeys_above_ground",
                "value": "4",
                "unit": None,
                "page": 3,
                "quote": "vier oberirdische Geschosse",
            },
            {"key": "building_class", "value": "GK 4", "unit": None, "page": 3, "quote": "Gebäudeklasse 4"},
        ],
    }
    return d.dossier_record(d.DossierReply.model_validate({**reply, **overrides}))


class TestRecord:
    def test_a_reply_becomes_the_stored_record(self):
        record = _record()
        assert record["version"] == d.DOSSIER_VERSION
        assert record["document_type"] == "building_description"
        assert record["parties"] == [{"role": "client", "name": "Huber Wohnbau GmbH"}]
        assert record["place"] == {"address": "Hubergasse 14", "municipality": "Wien", "state": None}
        assert [fact["key"] for fact in record["facts"]] == ["storeys_above_ground", "building_class"]

    def test_a_date_in_another_format_is_dropped_not_the_record(self):
        record = _record(dates=[{"kind": "issued", "date": "12.03.2025"}, {"kind": "plan_date", "date": "2025-01-31"}])
        assert record["dates"] == [{"kind": "plan_date", "date": "2025-01-31"}]

    def test_lists_are_bounded_and_quotes_clipped(self):
        facts = [{"key": "units", "value": str(n), "unit": None, "page": 1, "quote": "x" * 900} for n in range(40)]
        record = _record(facts=facts)
        assert len(record["facts"]) == d.MAX_FACTS
        assert len(record["facts"][0]["quote"]) == d.MAX_QUOTE_CHARS

    def test_a_page_that_is_no_page_is_none(self):
        record = _record(facts=[{"key": "units", "value": "12", "unit": None, "page": 0, "quote": None}])
        assert record["facts"][0]["page"] is None


class TestFactChanges:
    def _dossier(self, *facts):
        return {"facts": [{"key": k, "value": v, "unit": u, "page": p} for k, v, u, p in facts]}

    def test_a_fact_stated_differently_is_a_change_and_one_stated_alike_is_not(self):
        before = self._dossier(("storeys_above_ground", "4", None, 1), ("room_height", "2,60", "m", 2))
        after = self._dossier(("storeys_above_ground", "5", None, 1), ("room_height", "2.60", "m", 2))

        assert d.fact_changes(before, after) == [
            {"key": "storeys_above_ground", "before": "4", "after": "5", "page": 1}
        ]

    def test_a_fact_newly_stated_or_no_longer_stated(self):
        before = self._dossier(("units", "12", None, 3))
        after = self._dossier(("parking_spaces", "14", None, 4))

        changes = {c["key"]: (c["before"], c["after"]) for c in d.fact_changes(before, after)}
        assert changes == {"units": ("12", None), "parking_spaces": (None, "14")}

    def test_without_both_readings_there_is_nothing_to_compare(self):
        assert d.fact_changes(None, self._dossier(("units", "12", None, 3))) == []
        assert d.fact_changes(self._dossier(("units", "12", None, 3)), {"facts": []}) == []


class TestTheEscapeLevel:
    def test_the_record_keeps_an_escape_level(self):
        facts = [{"key": "escape_level", "value": "16,10", "unit": "m", "page": 2, "quote": "Fluchtniveau 16,10 m"}]
        record = _record(facts=facts)
        assert record["facts"][0]["key"] == "escape_level"
