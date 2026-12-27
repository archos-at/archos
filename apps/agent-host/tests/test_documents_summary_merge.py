from agent.knowledge.schema import AvailableDocument
from agent.knowledge.schema import FileInfo
from agent.knowledge.schema import FileStatus
from agent_host.routes.documents import _merge_summaries


def _file(name: str, summary: str | None = None) -> FileInfo:
    return FileInfo(
        file_id=name,
        file_name=name,
        collection_name="proj_abc",
        status=FileStatus.SUCCESS,
        summary=summary,
    )


def test_merges_summary_onto_matching_file():
    files = [_file("plan.pdf"), _file("specs.pdf")]
    summaries = [
        AvailableDocument(file_name="plan.pdf", summary="A ground-floor plan."),
        AvailableDocument(file_name="specs.pdf", summary="Structural specs."),
    ]

    _merge_summaries(files, summaries)

    assert files[0].summary == "A ground-floor plan."
    assert files[1].summary == "Structural specs."


def test_existing_summary_is_not_overwritten():
    files = [_file("plan.pdf", summary="Already set.")]
    summaries = [AvailableDocument(file_name="plan.pdf", summary="From store.")]

    _merge_summaries(files, summaries)

    assert files[0].summary == "Already set."


def test_two_files_of_one_name_each_take_their_own_documents_summary():
    bestand, draft = "aaaaaaaa-0000-4000-8000-00000000000a", "bbbbbbbb-0000-4000-8000-00000000000b"
    files = [_file("Plan.pdf"), _file("Plan.pdf")]
    files[0].document_id, files[1].document_id = bestand, draft
    summaries = [
        AvailableDocument(file_name="Plan.pdf", document_id=draft, summary="Der Entwurf."),
        AvailableDocument(file_name="Plan.pdf", document_id=bestand, summary="Der Bestand.", superseded_by_id=draft),
    ]

    merged = _merge_summaries(files, summaries)

    assert [(file.summary, file.superseded_by_id) for file in merged] == [
        ("Der Bestand.", draft),
        ("Der Entwurf.", None),
    ]


def test_a_summary_written_before_rows_carried_their_id_still_finds_its_file():
    files = [_file("Plan.pdf")]
    files[0].document_id = "aaaaaaaa-0000-4000-8000-00000000000a"

    merged = _merge_summaries(files, [AvailableDocument(file_name="Plan.pdf", summary="Ohne Id.")])

    assert merged[0].summary == "Ohne Id."


def test_a_file_with_no_row_yet_never_takes_the_row_of_another_document_of_its_name():
    bestand, draft = "aaaaaaaa-0000-4000-8000-00000000000a", "bbbbbbbb-0000-4000-8000-00000000000b"
    files = [_file("Plan.pdf"), _file("Plan.pdf")]
    files[0].document_id, files[1].document_id = bestand, draft

    merged = _merge_summaries(files, [AvailableDocument(file_name="Plan.pdf", document_id=bestand, summary="Nur A.")])

    assert [file.summary for file in merged] == ["Nur A.", None]
