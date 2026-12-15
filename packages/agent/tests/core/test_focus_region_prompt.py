import re

from agent_testing.deep_prompt import rendered_note
from langchain_core.messages import HumanMessage

from agent.common.focus_region import FocusRegion
from agent.core.models import ResearchAgentState
from agent.core.prompt import focus_region_block

HEADING = "## Focus region"
BOUNDARY_ANCHOR = "<turn_context>"
CANVAS = (
    [{"name": "look", "description": "x"}]
    + [{"name": f"canvas__{tool}", "description": "x"} for tool in ("highlight", "point")]
    + [{"name": f"ops__annotation_{tool}", "description": "x"} for tool in ("create", "reply_create")]
)
CANVAS_NAMES = [tool["name"] for tool in CANVAS]
WITHOUT_CANVAS = ["look"]
REGION = FocusRegion(page=2, x=0.05, y=0.1, w=0.25, h=0.2)
IN_A_THREAD = FocusRegion(page=3, x=0.8, y=0.7, w=0.1, h=0.1, annotation_id="33333333-0000-4000-8000-000000000003")
FILE_AS_PLAN = re.compile(r"(?<![\w-])(Plan|Pläne|Plänen|Planstand|Planstände|Planständen)(?![\w-])")


def _state(**fields) -> ResearchAgentState:
    return ResearchAgentState(messages=[HumanMessage(content="Ist das breit genug?")], **fields)


def _render(tools=CANVAS, **fields) -> str:
    return rendered_note(_state(**fields), tools)


class TestTheBlockReachesTheModel:
    def test_a_box_renders_its_section_below_the_cache_boundary(self):
        rendered = _render(focus_file_name="Grundriss_EG.pdf", focus_region=REGION)

        assert HEADING in rendered
        assert rendered.index(BOUNDARY_ANCHOR) < rendered.index(HEADING)

    def test_no_box_renders_no_section(self):
        assert HEADING not in _render(focus_file_name="Grundriss_EG.pdf")


class TestWhatItSays:
    def test_it_names_the_document_page_and_box_in_words(self):
        block = focus_region_block(_state(focus_file_name="Grundriss_EG.pdf", focus_region=REGION), CANVAS_NAMES)

        assert "page 2 of **Grundriss_EG.pdf**" in block
        assert "top left" in block
        assert "25 % of the page width and 20 % of the page height" in block
        assert "region=[0.050, 0.100, 0.250, 0.200]" in block

    def test_it_says_the_place_is_already_shown_and_to_look_only_for_more(self):
        block = focus_region_block(_state(focus_region=REGION), CANVAS_NAMES)

        assert "The `look` after the question already shows page 2 at this place" in block
        assert "Call `look` only to see more" in block
        assert "page 2 of the open document" in block

    def test_without_a_look_it_says_the_page_cannot_be_seen(self):
        block = focus_region_block(_state(focus_file_name="A.pdf", focus_region=REGION), ["read_file"])

        assert "You cannot look at the page" in block
        assert "already shows" not in block

    def test_without_the_canvas_tools_it_asks_for_no_canvas_work(self):
        block = focus_region_block(_state(focus_file_name="A.pdf", focus_region=REGION), WITHOUT_CANVAS)

        assert "already shows page 2" in block
        assert "canvas__" not in block and "ops__" not in block

    def test_a_thread_question_asks_the_model_to_answer_there_itself(self):
        block = focus_region_block(_state(focus_region=IN_A_THREAD, reply_in_thread=True), CANVAS_NAMES)

        assert "`ops__annotation_reply_create`" in block and IN_A_THREAD.annotation_id in block
        assert "bottom right" in block

    def test_a_box_alone_asks_for_no_reply(self):
        assert "reply_create" not in focus_region_block(_state(focus_region=IN_A_THREAD), CANVAS_NAMES)

    def test_it_says_how_the_answer_names_the_spots_it_points_to(self):
        block = focus_region_block(_state(focus_file_name="A.pdf", focus_region=REGION), CANVAS_NAMES)

        assert ":place[A]{page=2 x=0.412 y=0.220 w=0.050 h=0.040}" in block
        assert "the selected place itself needs no mark" in block
        assert "`:place[" not in focus_region_block(_state(focus_file_name="A.pdf", focus_region=REGION), ["read_file"])

    def test_a_spot_shown_to_the_asker_is_a_place_and_the_pointer_is_for_the_others(self):
        block = focus_region_block(_state(focus_file_name="A.pdf", focus_region=REGION), CANVAS_NAMES)

        assert "A spot you show the person goes in the answer as `:place`" in block
        assert "`canvas__highlight` and `canvas__point` only point the others" in block

    def test_it_claims_a_mark_on_the_plan_only_where_a_place_stands(self):
        for rendered in (
            focus_region_block(_state(focus_file_name="A.pdf", focus_region=REGION), CANVAS_NAMES),
            _render(focus_file_name="Grundriss_EG.pdf"),
        ):
            assert "Say a spot is marked on the plan only where its `:place` stands in your answer." in rendered

    def test_an_open_document_without_a_place_asks_for_place_marks_too(self):
        rendered = _render(focus_file_name="Grundriss_EG.pdf")

        assert "`:place[A]{page=2 x=0.430 y=0.240}`" in rendered
        assert "selected place" not in rendered
        assert rendered.count(":place[A]{page=2 x=0.412") == 1
        assert _render(focus_file_name="Grundriss_EG.pdf", focus_region=REGION).count(":place[A]{page=2 x=0.412") == 1

    def test_a_model_that_cannot_see_is_told_not_to_guess(self):
        assert "do not guess" in focus_region_block(_state(focus_region=REGION), CANVAS_NAMES)

    def test_it_never_calls_a_file_a_plan(self):
        for state in (_state(focus_region=REGION), _state(focus_region=IN_A_THREAD, reply_in_thread=True)):
            for tools in (CANVAS_NAMES, WITHOUT_CANVAS, ["read_file"]):
                assert not FILE_AS_PLAN.search(focus_region_block(state, tools) or "")
