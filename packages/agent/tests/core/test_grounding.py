from collections.abc import Callable
from pathlib import Path

import pytest
from agent_testing.ifc_engine import TREE_HITS_RAISE_ON_IFCOPENSHELL_0_9

from agent.common.tool_facts import collecting_facts
from agent.core.answer_check import prose_without_references
from agent.tools.bim.measure_register import _render
from agent.tools.door_records import recording_door_records
from agent.tools.workspace.client import ToolResult
from agent.tools.workspace.door_facts import note_door_answer

FIXTURES = Path(__file__).resolve().parents[4] / "packages" / "ifc-spatial-py" / "tests" / "fixtures"
HOUSE = FIXTURES / "Ifc4_SampleHouse.ifc"
NO_GEOMETRY = FIXTURES / "house-with-rooms.ifc"
NO_STOREYS = FIXTURES / "road-ifc4x3.ifc"


def _grounded(render: Callable[[], str]) -> tuple[str, bool]:
    with recording_door_records() as recorded:
        text = render()
        records = recorded.records()
    with collecting_facts() as facts:
        note_door_answer(ToolResult(text="x", records=records))
    return text, facts.measured


@pytest.fixture(scope="module")
def run():
    engine = pytest.importorskip("ifc_spatial.tools", reason="the spatial engine is not installed")
    tools = engine.create_tools()
    handles: dict[Path, str] = {}

    def call(path: Path, operation: str, **args) -> tuple[str, bool]:
        if path not in handles:
            handles[path] = engine.call(tools, "open_model", {"path": str(path)})["contentHash"]
        payload = engine.call(tools, operation, {"model": handles[path], **args})
        return _grounded(lambda: _render(operation, payload, source={}, handle=""))

    return call


def _answer(**kwargs) -> dict:
    envelope = pytest.importorskip("ifc_spatial.envelope", reason="the spatial engine is not installed")

    kwargs.setdefault("from_", ["3cUkl32yn9qRSPvBJVyWcE"])
    kwargs.setdefault("method", "clearHeight(space)")
    return envelope.Answer(**kwargs).to_dict()


class TestMeasurementDetectionAgainstTheRealRenderer:
    def test_computed_answer_is_measurement_grounding(self):
        result, measured = _grounded(
            lambda: _render(
                "measure", _answer(value=2.7, unit="m", tolerance=0.005, provenance="computed", decidable=True)
            )
        )
        assert "gemessen" in result
        assert measured is True

    def test_declared_answer_is_measurement_grounding(self):
        result, measured = _grounded(
            lambda: _render(
                "measure", _answer(value=15.4, unit="m²", tolerance=None, provenance="declared", decidable=True)
            )
        )
        assert "deklariert" in result
        assert measured is True

    def test_inferred_answer_is_not_grounding(self):
        result, measured = _grounded(
            lambda: _render(
                "measure",
                _answer(value=0.9, unit="m", tolerance=None, provenance="inferred", confidence=0.6, decidable=True),
            )
        )
        assert measured is False

    def test_undecidable_finding_is_not_grounding(self):
        envelope = pytest.importorskip("ifc_spatial.envelope", reason="the spatial engine is not installed")
        MissingFact = envelope.MissingFact

        result, measured = _grounded(
            lambda: _render(
                "measure",
                _answer(
                    value=None,
                    unit=None,
                    tolerance=None,
                    provenance="computed",
                    decidable=False,
                    missing=MissingFact(
                        what="keine IfcSpace-Elemente",
                        remedy="Räume im CAD anlegen — ohne sie gibt es keine Raumhöhe, die gemessen werden könnte.",
                    ),
                ),
            )
        )
        assert "gemessen" in result
        assert measured is False


class TestMeasurementDetectionAgainstTheRealEngine:
    @TREE_HITS_RAISE_ON_IFCOPENSHELL_0_9
    def test_a_survey_that_measured_something_is_grounding(self, run):
        result, measured = run(HOUSE, "survey", measure="clearHeight", roomKind="alle")
        assert "on 4 of 4 elements" in result
        assert measured is True

    def test_a_survey_that_measured_nothing_is_not_grounding(self, run):
        result, measured = run(NO_GEOMETRY, "survey", measure="clearHeight", roomKind="alle")
        assert result.startswith("gemessen: clearHeight on 0 of 2 elements")
        assert measured is False

    def test_an_all_undecidable_element_profile_is_not_grounding(self, run):
        result, measured = run(NO_GEOMETRY, "element_profile", globalId="2Haus0Raeume00Wall0001")
        assert result.startswith("gemessen on Aussenwand Sued")
        assert "UNDECIDABLE" in result
        assert measured is False

    def test_an_undecidable_escape_level_is_not_grounding(self, run):
        result, measured = run(NO_STOREYS, "fire", kind="escape_level")
        assert result.startswith("UNDECIDABLE")
        assert "gemessen werden könnte" in result
        assert measured is False


class TestTheBibliographyStripIsNotAnEscapeHatch:
    def test_prose_after_a_reference_heading_is_not_a_reference(self):
        content = (
            "Die Höhe beträgt 2,20 m.\n\n"
            "**Quellen:**\n"
            "- [1] OIB-Richtlinie 4 - https://example.invalid/oib4\n\n"
            "Die Ausführung erfüllt die Anforderung nicht und ist unzulässig."
        )
        kept = prose_without_references(content)
        assert "unzulässig" in kept

    def test_a_heading_inside_a_fenced_block_is_not_a_reference_list(self):
        content = "Beispiel:\n\n```md\n## Sources\n- [1] foo\n```\n\nDer Raum ist damit unzulässig."
        kept = prose_without_references(content)
        assert "unzulässig" in kept
        assert "Raum" in kept

    @pytest.mark.parametrize(
        "content",
        [
            "Die Höhe beträgt 2,20 m.\n\n**Quellen:**\n- [1] Wiener Bauordnung - https://example.invalid/bo",
            "Die Höhe beträgt 2,20 m.\n\n### Sources\n- [1] OIB 4 - https://example.invalid/oib4\n",
            "Die Höhe beträgt 2,20 m.\n\n**References:**\n1. https://example.invalid/x\n",
            "Die Höhe beträgt 2,20 m.\n\n**Quellen:**\n[1] Wiener Bauordnung\n",
        ],
    )
    def test_a_genuinely_trailing_list_is_still_removed(self, content):
        kept = prose_without_references(content)
        assert kept.strip() == "Die Höhe beträgt 2,20 m."

    @pytest.mark.parametrize(
        "content",
        [
            "Die Höhe beträgt 2,20 m.\n\n**Quellen:**\n"
            "- [1] Wiener Bauordnung — https://example.invalid/bo\n"
            "- Damit ist der Raum unzulässig und darf nicht als Aufenthaltsraum genutzt werden.",
            "Die Höhe beträgt 2,20 m.\n\n## Quellen\n"
            "1. OIB-Richtlinie 3, https://example.invalid/oib3\n"
            "2. Der Raum erfüllt die Anforderung nicht.",
            "Die Höhe beträgt 2,20 m.\n\n**Quellen:**\n"
            "- [1] Wiener Bauordnung — https://example.invalid/bo\n"
            "  - Der Raum ist unzulässig.",
        ],
    )
    def test_list_punctuation_alone_does_not_make_a_line_a_reference(self, content):
        kept = prose_without_references(content)
        assert "Raum" in kept

    def test_an_answer_without_a_reference_list_is_untouched(self):
        content = "Die lichte Raumhöhe beträgt 2,70 m (gemessen ±5 mm)."
        assert prose_without_references(content) == content
