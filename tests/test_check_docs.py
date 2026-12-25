from __future__ import annotations

import importlib.util
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="module")
def docs():
    spec = importlib.util.spec_from_file_location("check_docs", ROOT / "ci" / "checks" / "check_docs.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize(
    ("page", "belongs"),
    [
        ("docs/decisions.md", True),
        ("docs/deployment/rollback.md", True),
        ("docs/compliance/vendor-audit-2026-11.md", True),
        ("docs/howto/overview.md", False),
        ("docs/deployment/measurement-2026-11.md", False),
    ],
)
def test_a_docs_page_needs_a_reason_and_no_date(docs, page, belongs):
    assert (docs.check_page_belongs({page}) == []) is belongs


def test_a_page_and_a_guide_have_a_size(docs):
    assert docs.check_budget("AGENTS.md", docs.GUIDE_BYTES) == []
    assert docs.check_budget("AGENTS.md", docs.GUIDE_BYTES + 1)
    assert docs.check_budget("apps/files/README.md", docs.GUIDE_BYTES + 1) == []
    assert docs.check_budget("apps/files/README.md", docs.PAGE_BYTES + 1)


def test_a_list_of_gotchas_is_refused(docs):
    assert docs.check_workarounds("skills/x.md", "# X\n\n## Known gotchas\n")
    assert not docs.check_workarounds("skills/x.md", "# X\n\nA gotcha in a sentence.\n")


def test_a_link_and_a_path_must_name_something(docs):
    paths = docs.with_directories({"docs/deployment/rollback.md", "apps/workspace/bff/authz/decide.ts"})
    assert docs.check_links("docs/README.md", "[x](deployment/rollback.md#a) [y](https://a.b)", paths) == []
    assert docs.check_links("docs/README.md", "[x](deployment/gone.md)", paths)
    known = docs.tails(paths)
    assert docs.check_paths("a.md", "`bff/authz/decide.ts` `node_modules/x/y.js` `bff/`", known) == []
    assert docs.check_paths("a.md", "`bff/authz/gone.ts`", known)


def test_a_task_must_exist(docs):
    assert docs.check_tasks("a.md", "`task db:test:rls`", {"db:test:rls"}) == []
    assert docs.check_tasks("a.md", "`task db:gone`", {"db:test:rls"})


def test_decisions_are_numbered_once_and_in_order(docs):
    known, retired, errors = docs.decision_numbers(
        "| 0002 | a |\n| 0003 | b |\n\n## No longer in force\n\n0001 → 0002.\n"
    )
    assert (known, retired, errors) == ({"0002", "0003"}, {"0001": "0002"}, [])
    assert docs.decision_numbers("| 0003 | a |\n| 0003 | b |\n")[2]


def test_code_that_cites_an_overturned_decision_is_sent_to_its_successor(docs, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    subprocess.run(["git", "init", "-q"], check=True)
    Path("a.py").write_text("# ADR-0002, ADR-0001, ADR-0009\n")
    subprocess.run(["git", "add", "a.py"], check=True)
    errors = docs.check_cited_decisions({"0002"}, {"0001": "0002"})
    assert [error.split(": ", 1)[1] for error in errors] == [
        "ADR-0001 is no longer in force; cite ADR-0002.",
        "ADR-0009 has no row in force in docs/decisions.md.",
    ]


@pytest.mark.parametrize(
    ("text", "whole"),
    [
        ("# A\n\n## B\n\nwords\n", True),
        ("# A\n\nRun:\n\n```bash\n# not a heading\n```\n", True),
        ("# A\n\n## Restore after losing every peer\n\n## B\n\nwords\n", False),
        ("# A\n\nwords\n\n## Restore\n", False),
        ("# A\n\nPaste the secrets:\n\n## B\n\nwords\n", False),
    ],
)
def test_a_cut_leaves_no_hole(docs, text, whole):
    assert (docs.check_whole("docs/x.md", text) == []) is whole


def test_only_the_root_guide_is_kept(docs):
    assert docs.check_one_guide({"AGENTS.md", "apps/files/README.md"}) == []
    assert docs.check_one_guide({"AGENTS.md", "apps/files/AGENTS.md"})


def test_a_guide_without_its_bridge_is_refused(docs, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    assert docs.check_guide_loads("AGENTS.md", {"AGENTS.md"})
    Path("CLAUDE.md").write_text("@AGENTS.md\n")
    assert docs.check_guide_loads("AGENTS.md", {"AGENTS.md", "CLAUDE.md"}) == []


def test_code_that_names_a_deleted_page_is_refused(docs, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    subprocess.run(["git", "init", "-q"], check=True)
    Path("a.py").write_text("# docs/decisions.md, docs/howto/gone.md\n# https://x.io/docs/page.md my-docs/page.md\n")
    subprocess.run(["git", "add", "a.py"], check=True)
    assert [e.split(" ")[1] for e in docs.check_named_pages({"docs/decisions.md"})] == ["docs/howto/gone.md"]


def test_the_real_tree_passes(docs, monkeypatch):
    monkeypatch.chdir(ROOT)
    assert docs.main() == 0
