import json
import re
from pathlib import Path

import agent_host.routes
from agent.common.merged_routes import MERGED_ROUTES_PATH

ROUTES = Path(agent_host.routes.__file__).parent
CALLS_A_MODEL = re.compile(
    r"_llm_call import|resolve_office_vlm_credential|resolve_llm|complete_json|track_llm_costs|"
    r"record_completion_usage|summary_llm|decide_many|revision_recheck\.recheck|photos\.check\("
)
READS_THAT_START_IT: dict[str, tuple[str, ...]] = {
    "_dictation_polish": (),
    "_dictation_text": (),
    "cleanup_proposal": ("project-cleanup-propose",),
    "consistency_check": ("project-consistency-check",),
    "dictation": (),
    "document_revisions": (),
    "feedback_digest": ("platform-answer-feedback-digest-get",),
    "filing_fit": (),
    "folder_proposals": (),
    "generate_conversation_title": (),
    "generate_summary": (),
    "internal_tools": ("document-look", "drawing-measure"),
    "job_handlers": (),
    "lesson_distill": (),
    "project_experience": (),
    "revision_compare": ("document-revision-compare",),
    "revision_recheck": ("annotation-recheck",),
    "site_photo_check": (),
    "skill_review": ("skill-review",),
    "source_reading": (),
}


def test_every_route_that_calls_a_model_says_which_reads_reach_it():
    calling = {
        path.stem
        for path in ROUTES.glob("*.py")
        if path.stem != "_llm_call" and CALLS_A_MODEL.search(path.read_text(encoding="utf-8"))
    }

    assert calling - set(READS_THAT_START_IT) == set()


def test_the_reads_marked_as_starting_a_model_are_those():
    marked = json.loads(MERGED_ROUTES_PATH.read_text(encoding="utf-8"))["startsModel"]

    assert set(marked) == {name for names in READS_THAT_START_IT.values() for name in names}
