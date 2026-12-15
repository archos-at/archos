from __future__ import annotations

from agent.common.version_ref import history_lines
from agent.common.version_ref import parse_selector
from agent.common.version_ref import served_version
from agent.common.version_ref import split_version
from agent.common.version_ref import version_line
from agent.common.version_ref import version_tag

VERSION_ID = "0b8d6f5e-1c2a-4e3b-9f00-aa11bb22cc33"


def _answer(**overrides):
    answer = {
        "versionId": VERSION_ID,
        "versionNumber": 2,
        "versionState": "superseded",
        "indexCode": "B",
        "contentHash": "sha256:abc",
        "isCurrent": False,
        "current": {"versionId": "current-id", "versionNumber": 3, "versionState": "published"},
        "newerDraft": None,
        "versionCount": 3,
    }
    return {**answer, **overrides}


class TestNamingAVersion:
    def test_a_number_and_an_id_are_versions(self) -> None:
        assert split_version("Plan.pdf@v3") == ("Plan.pdf", parse_selector("v3"))
        assert split_version(f"Plan.pdf@{VERSION_ID.upper()}")[1].query == VERSION_ID

    def test_it_splits_on_the_last_at_after_a_folder_path(self) -> None:
        name, version = split_version("/project/Pläne/a@b/Plan.pdf@v12")
        assert (name, version.query) == ("/project/Pläne/a@b/Plan.pdf", "v12")

    def test_a_file_literally_named_with_an_at_wins(self) -> None:
        assert split_version("x@v2.pdf") == ("x@v2.pdf", None)
        assert split_version("Plan@v2", names_a_file=lambda name: name == "Plan@v2") == ("Plan@v2", None)

    def test_anything_else_after_an_at_is_part_of_the_name(self) -> None:
        for name in ("mail@office.at.pdf", "Plan.pdf@latest", "Plan.pdf@v0", "@v3"):
            assert split_version(name) == (name, None)


class TestTheReadHeader:
    def test_an_older_version_names_the_current_one_and_its_hash(self) -> None:
        line = version_line("Plan.pdf", served_version(_answer()))
        assert line.startswith("Version: v2 (Index B) of 3, superseded.")
        assert "The current version is v3: Plan.pdf@v3." in line
        assert "Content hash sha256:abc: send it as ifMatch" in line

    def test_the_current_version_says_so_and_names_a_newer_draft(self) -> None:
        newer = {"versionId": "draft-id", "versionNumber": 4, "versionState": "draft"}
        served = served_version(_answer(versionState="published", isCurrent=True, newerDraft=newer))
        line = version_line("Plan.pdf", served)
        assert line.startswith("Version: v2 (Index B) of 3, current.")
        assert "A newer draft exists, not signed off: Plan.pdf@v4." in line
        assert version_tag(served) == "v2 (Index B) of 3, current"

    def test_a_draft_with_nothing_signed_off_says_so(self) -> None:
        served = served_version(_answer(versionState="draft", current=None))
        assert "Nothing of this file is signed off yet." in version_line("Plan.pdf", served)

    def test_a_file_without_versions_reads_as_its_only_file(self) -> None:
        served = served_version({"versionState": "unversioned"})
        assert version_line("Plan.pdf", served) == "Version: Plan.pdf has no version history; this is its only file."
        assert version_tag(served) == ""


def test_the_history_says_how_to_read_each_version_and_never_offers_a_held_one() -> None:
    lines = history_lines(
        "Plan.pdf",
        [
            {"versionNumber": 2, "versionState": "published", "isCurrent": True, "readable": True},
            {"versionNumber": 1, "versionState": "superseded", "readable": False},
        ],
    )
    assert lines[0] == 'Versions of "Plan.pdf", newest first (2):'
    assert lines[1].endswith("Read: Plan.pdf@v2")
    assert lines[2].endswith("not readable by a model (screening)")


def test_a_signed_off_item_with_a_draft_beside_it_names_the_draft() -> None:
    draft = {"versionId": "draft-id", "versionNumber": 1, "versionState": "draft"}
    served = served_version({"versionState": "unversioned", "isCurrent": True, "newerDraft": draft})
    assert version_line("Plan.pdf", served) == (
        "Version: Plan.pdf, signed off. A newer draft exists, not signed off: Plan.pdf@v1."
    )
