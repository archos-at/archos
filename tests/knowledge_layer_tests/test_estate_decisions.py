from __future__ import annotations

import json
from types import SimpleNamespace

import pytest
from knowledge_layer.estate import decisions
from knowledge_layer.estate.decisions import DecisionsUnread
from knowledge_layer_testing.estate_listing import _backend
from knowledge_layer_testing.estate_listing import _no_in_flight  # noqa: F401 - autouse fixture

from agent import project_context
from agent.tools.workspace import register
from agent.tools.workspace.client import WorkspaceError


def _row(number, folder, slug, standing, statement, **more):
    path = f"/decisions/{folder + '/' if folder else ''}{number}-{slug}.md"
    head = f"---\nnumber: {number}\nstatus: {standing}\n---"
    text = f'{head}\n\n# "{statement}"\n\n## Why\n\n> {more.pop("why", "Kosten")}\n'
    return {
        "number": number,
        "folder": folder or None,
        "path": path,
        "standing": standing,
        "statement": statement,
        "appliesTo": None,
        "decidedOn": "2026-11-03",
        "file": text,
        **more,
    }


ROWS = [
    _row(1, "Fenster", "holzfenster", "replaced", "Holzfenster im ganzen Haus"),
    _row(2, "Fenster", "holz-alu", "confirmed", "Holz-Alu-Fenster", why="Holzfenster brauchen zu viel Pflege"),
    _row(3, "Fenster", "kunststoff", "unconfirmed", "Kunststofffenster im Hof", appliesTo="Haus B"),
    _row(4, "Dach", "gruendach", "confirmed", "Gründach extensiv"),
    _row(5, None, "farbe", "open", "Welche Farbe hat die Fassade?"),
    _row(6, "Dach", "blechdach", "not_decided", "Blechdach"),
    _row(7, "Dach", "kiesdach", "outdated", "Kiesdach"),
]


@pytest.fixture
def asked(monkeypatch):
    calls: list = []

    async def answer(name, given):
        calls.append((name, given))
        first = "cursor" not in given
        page = {"decisions": ROWS[:3] if first else ROWS[3:], "nextCursor": "3" if first else None}
        return SimpleNamespace(is_error=False, failed_on_server=False, problem=None, structured=page)

    monkeypatch.setattr(project_context, "get_project_id_from_context", lambda: "project-a")
    monkeypatch.setattr(register, "read_operation_result", answer)
    return calls


async def test_every_page_is_read_as_the_person_asking_and_what_was_not_decided_is_left_out(asked) -> None:
    log = await decisions.decision_files()
    assert [file.number for file in log.files] == [4, 2, 3, 5, 1, 7]
    assert [name for name, _ in asked] == ["project-get", "project-get"]
    assert asked[0][1] == {"view": "decisions", "projectId": "project-a", "asFiles": "true", "limit": 200}
    assert asked[1][1]["cursor"] == "3"


async def test_the_root_names_the_decisions_beside_the_documents(asked) -> None:
    root = (await _backend().ls("/")).text
    assert "/project/" in root
    assert (
        "/decisions/  6 decisions · what this project decided "
        "(holds: 2, not confirmed: 1, open question: 1, replaced: 1, no longer holds: 1)" in root
    )


async def test_folders_come_first_and_the_loose_ones_after_them(asked) -> None:
    lines = (await _backend().ls("/decisions/")).text.split("\n")
    assert lines[1:4] == [
        "Dach/   2 decisions, holds: 1, no longer holds: 1",
        "Fenster/   3 decisions, holds: 1, not confirmed: 1, replaced: 1",
        '5-farbe.md   open question · 2026-11-03 · "Welche Farbe hat die Fassade?"',
    ]


async def test_a_folder_says_of_each_file_whether_it_holds(asked) -> None:
    lines = (await _backend().ls("/decisions/fenster")).text.split("\n")
    assert lines[1:4] == [
        '2-holz-alu.md   holds · 2026-11-03 · "Holz-Alu-Fenster"',
        '3-kunststoff.md   not confirmed · only for "Haus B" · 2026-11-03 · "Kunststofffenster im Hof"',
        '1-holzfenster.md   replaced · 2026-11-03 · "Holzfenster im ganzen Haus"',
    ]
    assert (await _backend().ls("/decisions/Keller/")).status == "error"


async def test_a_tree_shows_the_files_below_their_folders(asked) -> None:
    assert "  4-gruendach.md   holds" in (await _backend().ls("/decisions/", depth=2)).text


@pytest.mark.parametrize(
    ("pattern", "path", "found"),
    [
        ("*fenster*", "/decisions/", [1]),
        ("Fenster/*.md", "/decisions/", [2, 3, 1]),
        ("/decisions/**/4-*", None, [4]),
        ("*.md", "/decisions/Dach/", [4, 7]),
        ("*.pdf", "/decisions/", []),
    ],
)
async def test_a_name_pattern(asked, pattern, path, found) -> None:
    text = (await _backend().glob(pattern, path)).text
    listed = [row["number"] for row in ROWS if row["path"] in text]
    assert sorted(listed) == sorted(found)


async def test_a_search_without_a_place_finds_a_decision_beside_a_document(asked) -> None:
    text = (await _backend().glob("*{brandschutz,gruendach}*")).text
    assert (
        "/project/Gutachten/Brandschutz/Brandschutzkonzept.pdf.md" in text and "/decisions/Dach/4-gruendach.md" in text
    )
    assert "/decisions/" not in (await _backend().glob("*dach*", "/project/")).text


async def test_wording_is_found_in_the_reason_and_every_hit_says_whether_it_holds(asked) -> None:
    result = await _backend().grep("holzfenster", path="/decisions/", output_mode="content")
    assert result.status == "ok"
    assert "stands in 2 of 6 decisions" in result.text
    assert '/decisions/Fenster/2-holz-alu.md   holds · 2026-11-03 · "Holz-Alu-Fenster"' in result.text
    assert "> > Holzfenster brauchen zu viel Pflege" in result.text
    assert "/decisions/Fenster/1-holzfenster.md   replaced" in result.text


async def test_wording_in_one_folder_one_file_and_by_name(asked) -> None:
    backend = _backend()
    assert "in 0" not in (await backend.grep("Kosten", path="/decisions/Dach/")).text
    assert "1 of 1 decision" in (await backend.grep("Kosten", path="/decisions/Dach/4-gruendach.md")).text
    assert "1 of 1 decision" in (await backend.grep("Kosten", path="/decisions/", glob="3-*")).text
    assert 'No match for "Lift" in 6 decisions.' in (await backend.grep("Lift", path="/decisions/")).text


@pytest.mark.parametrize(
    "path", ["/decisions/Fenster/2-holz-alu.md", "/decisions/12-alt/2-alter-name.md", "/decisions/2"]
)
async def test_the_number_leads_there_whatever_folder_or_words_stand_around_it(asked, path) -> None:
    result = await _backend().read_file(path)
    assert "/decisions/Fenster/2-holz-alu.md" in result.text and '# "Holz-Alu-Fenster"' in result.text
    assert 'by its number, "No. 2"' in result.text
    assert ("is now /decisions/Fenster/2-holz-alu.md" in result.text) == (path != "/decisions/Fenster/2-holz-alu.md")


async def test_a_number_nobody_recorded_or_may_read(asked) -> None:
    result = await _backend().read_file("/decisions/99-lift.md")
    assert result.status == "error" and "No decision" in result.text


async def _unread():
    raise DecisionsUnread(decisions.UNREAD)


async def _no_project():
    return decisions.DecisionLog(refusal=decisions.NO_PROJECT)


async def test_a_failed_read_is_said_and_never_reads_as_nothing_decided() -> None:
    backend = _backend()
    backend._decisions_loader = _unread
    for result in (
        await backend.ls("/decisions/"),
        await backend.glob("*", "/decisions/"),
        await backend.grep("Holz", path="/decisions/"),
        await backend.read_file("/decisions/2-holz-alu.md"),
    ):
        assert result.status == "error" and "This is not a no" in result.text
    for result in (await backend.ls("/"), await backend.glob("*brandschutz*")):
        assert result.status == "ok" and "/project/" in result.text and "This is not a no" in result.text


async def test_an_office_whose_decision_log_is_off_hears_of_it_only_where_decisions_were_asked_for(monkeypatch) -> None:
    calls: list = []

    async def refused(name, given):
        calls.append(name)
        problem = {"status": 403, "code": "feature_disabled"}
        return SimpleNamespace(is_error=True, failed_on_server=False, structured=None, problem=problem)

    monkeypatch.setattr(project_context, "get_project_id_from_context", lambda: "project-a")
    monkeypatch.setattr(register, "read_operation_result", refused)
    backend = _backend()
    for text in ((await backend.ls("/")).text, (await backend.glob("**/*fenster*")).text):
        assert "decision" not in text
    assert len(calls) == 2
    assert (await backend.ls("/decisions/")).text == decisions.SWITCHED_OFF


async def test_a_call_without_a_project_says_so_only_where_decisions_were_asked_for() -> None:
    backend = _backend()
    backend._decisions_loader = _no_project
    assert decisions.NO_PROJECT in (await backend.ls("/decisions/")).text
    assert "/decisions/" not in (await backend.ls("/")).text
    assert "/decisions/" not in (await backend.glob("*brandschutz*")).text


@pytest.mark.parametrize("failure", ["refused", "unreachable", "garbled"])
async def test_an_answer_that_is_no_list_is_a_failure(asked, monkeypatch, failure) -> None:
    async def answer(_name, _given):
        if failure == "unreachable":
            raise WorkspaceError("down")
        return SimpleNamespace(
            is_error=failure == "refused",
            failed_on_server=False,
            problem=None,
            structured=json.loads('{"code": "forbidden"}'),
        )

    monkeypatch.setattr(register, "read_operation_result", answer)
    with pytest.raises(DecisionsUnread):
        await decisions.decision_files()


@pytest.mark.parametrize(
    ("given", "said"),
    [
        ({"how": "list", "path": "/decisions/"}, "Fenster/   3 decisions"),
        ({"how": "tree", "path": "/decisions/"}, "  4-gruendach.md   holds"),
        ({"how": "revisions", "path": "/decisions/4-gruendach.md"}, "view: decision"),
        ({"how": "list", "path": "/decisions/", "doc_class": "plan"}, "view: decision"),
    ],
)
async def test_the_tool_lists_them_like_any_folder(asked, monkeypatch, given, said) -> None:
    from knowledge_layer.estate import backend as estate
    from knowledge_layer.estate import tool

    monkeypatch.setattr(estate, "EstateBackend", lambda _config: _backend())
    builder = SimpleNamespace(get_function_config=lambda _ref: SimpleNamespace())
    async with tool.files_browse(tool.FilesBrowseConfig(), builder) as browse:
        assert said in str(await browse.single_fn(tool.FilesBrowseInput(**given)))


async def test_where_others_read_along_it_asks_for_what_everybody_may_read_and_says_so(asked, monkeypatch) -> None:
    calls: list = []

    async def answer(_name, given):
        calls.append(given.get("forEverybody"))
        if "forEverybody" not in given:
            return SimpleNamespace(is_error=True, failed_on_server=False, problem=None, structured=None)
        page = {
            "decisions": [ROWS[0]] if "cursor" in given else [ROWS[3]],
            "nextCursor": None if "cursor" in given else "1",
        }
        return SimpleNamespace(is_error=False, failed_on_server=False, problem=None, structured=page)

    monkeypatch.setattr(register, "read_operation_result", answer)
    listed = (await _backend().ls("/decisions/")).text
    assert "2 decisions" in listed and listed.endswith(decisions.OTHERS_READ_ALONG)
    assert calls == [None, "true", "true"]
    assert decisions.OTHERS_READ_ALONG in (await _backend().read_file("/decisions/99-x.md")).text


@pytest.mark.parametrize("folder", ["4. OG", "Keller", "4OG"])
async def test_a_folder_that_is_not_there_is_never_taken_for_the_decision_of_its_number(asked, folder) -> None:
    path = f"/decisions/{folder}/"
    for text in ((await _backend().glob("*.md", path)).text, (await _backend().grep("Kosten", path=path)).text):
        assert f'No folder "{folder}"' in text and "gruendach" not in text
