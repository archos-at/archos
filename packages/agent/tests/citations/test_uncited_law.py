import pytest
from agent_testing.deep_rounds import DeepRounds
from agent_testing.scripted_chat import ScriptedChatModel
from langchain_core.messages import AIMessage

from agent.citations.extraction import extract_sources_from_tool_result
from agent.citations.session import begin_turn_capture
from agent.citations.session import end_turn_capture
from agent.citations.session import record_turn_capture
from agent.citations.uncited_law import law_named_but_uncited
from agent.common.data_sources import source_id_for_call
from agent.core.deep.middleware.cite import CITE_ASKED
from agent.core.deep.middleware.cite import CiteWhatWasReadMiddleware

WORK = "Wiener Bautechnikverordnung 2023"


def _read(*loci: str):
    hits = "\n".join(
        f"--- Result {n} ---\nSource: {WORK}\nCollection: ris/LrKons/Wien\nShelf: base\n"
        f"Dokumentart: law — Gesetz / Bauordnung\nPunkt: {locus}\nCitation: {WORK}, {locus}\n"
        f"Content Type: text\nRelevance Score: 1.00\n\n<document_content>\n{locus}.\n</document_content>\n"
        for n, locus in enumerate(loci, 1)
    )
    text = f"Found {len(loci)} relevant passage(s) in 1 document(s):\n\n{hits}"
    return extract_sources_from_tool_result("law_lookup", text, source_id=source_id_for_call("law_lookup"))


UNCITED = (
    "In Wien ist die OIB-Richtlinie 2, Ausgabe Mai 2023, seit 23. Februar 2024 durch die "
    "Wiener Bautechnikverordnung 2023, LGBl. Nr. 14/2024, verbindlich."
)


class TestALawNamedButNotCited:
    def test_names_the_work_with_the_keys_of_every_passage_read(self):
        assert law_named_but_uncited(UNCITED, _read("§ 1", "§ 2")) == {
            "Wiener Bautechnikverordnung": [f"{WORK}, § 1", f"{WORK}, § 2"]
        }

    def test_the_work_named_without_its_year_counts(self):
        answer = "Die Richtlinie gilt durch die Wiener Bautechnikverordnung, LGBl. Nr. 26/2026."
        assert list(law_named_but_uncited(answer, _read("§ 1"))) == ["Wiener Bautechnikverordnung"]

    @pytest.mark.parametrize(
        "answer",
        [
            f"{UNCITED} [1]\n\n**Quellen:**\n- [1] {WORK}, § 1",
            f"{UNCITED} [{WORK}, § 1]",
            "In Wien gilt die Ausgabe Mai 2023.",
        ],
    )
    def test_an_answer_that_cites_or_names_no_law_read_is_left_alone(self, answer):
        assert law_named_but_uncited(answer, _read("§ 1")) == {}


@pytest.fixture
def read_this_turn():
    token = begin_turn_capture()
    record_turn_capture(_read("§ 1", "§ 2"))
    yield
    end_turn_capture(token)


class TestTheAnswerIsWrittenAgainOnce:
    async def test_an_uncited_answer_is_asked_once_to_cite_the_passage_it_rests_on(self, read_this_turn):
        seen: list[list] = []

        def reply(messages):
            seen.append(messages)
            asked = any("cites no passage" in str(m.content) for m in messages)
            return AIMessage(content=f"{UNCITED} [1]\n\n**Quellen:**\n- [1] {WORK}, § 1" if asked else UNCITED)

        run = await DeepRounds(ScriptedChatModel(script=[reply]), [], inner=[CiteWhatWasReadMiddleware()]).turn()

        assert len(seen) == 2
        assert f"`{WORK}, § 1`; `{WORK}, § 2`" in str(seen[1][-1].content)
        assert run.messages[-1].content.endswith(f"- [1] {WORK}, § 1")
        assert run.values[CITE_ASKED] == ""

    async def test_an_answer_still_uncited_after_the_ask_is_kept_and_not_asked_again(self, read_this_turn):
        calls: list[int] = []

        def reply(messages):
            calls.append(1)
            return AIMessage(content=UNCITED)

        run = await DeepRounds(ScriptedChatModel(script=[reply]), [], inner=[CiteWhatWasReadMiddleware()]).turn()

        assert len(calls) == 2
        assert run.messages[-1].content == UNCITED

    async def test_a_cited_answer_is_written_once(self, read_this_turn):
        calls: list[int] = []

        def reply(messages):
            calls.append(1)
            return AIMessage(content=f"{UNCITED} [1]\n\n**Quellen:**\n- [1] {WORK}, § 1")

        await DeepRounds(ScriptedChatModel(script=[reply]), [], inner=[CiteWhatWasReadMiddleware()]).turn()

        assert len(calls) == 1
