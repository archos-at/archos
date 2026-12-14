from __future__ import annotations

import importlib
import importlib.metadata
import inspect
import re
import tomllib
from pathlib import Path
from types import SimpleNamespace
from typing import get_args

import pytest

REPO_ROOT = Path(__file__).resolve().parents[3]


def test_the_installed_release_is_the_pinned_one() -> None:
    pyproject = tomllib.loads((REPO_ROOT / "packages" / "agent" / "pyproject.toml").read_text(encoding="utf-8"))
    pins = [dep for dep in pyproject["project"]["dependencies"] if re.match(r"deepagents\s*[=<>~!]", dep)]
    assert len(pins) == 1 and pins[0].startswith("deepagents=="), (
        f"deepagents must be pinned exactly in pyproject.toml, found {pins}: every 0.7 patch release has "
        "changed something a test in this file checks."
    )
    pinned = pins[0].removeprefix("deepagents==")
    installed = importlib.metadata.version("deepagents")
    assert installed == pinned, f"venv has deepagents {installed}, pyproject pins {pinned}: run `uv sync --group dev`"


def test_the_filesystem_tool_names_are_the_ones_our_allowlists_use() -> None:
    from deepagents.middleware.filesystem import FsToolName

    from agent.tools.documents.tools import DRAFT_TOOL_NAMES

    known = set(get_args(FsToolName))
    assert known == {"ls", "read_file", "write_file", "edit_file", "delete", "glob", "grep", "execute"}, (
        f"FsToolName is now {sorted(known)}. A new tool is offered to every agent that does not pass "
        "`tools=`; decide whether DRAFT_TOOL_NAMES (tools/documents/tools.py) should list it."
    )
    assert set(DRAFT_TOOL_NAMES) <= known


_OVERRIDDEN_BUILDERS = ("_create_read_file_tool", "_create_ls_tool", "_create_glob_tool", "_create_grep_tool")


@pytest.mark.parametrize("builder", _OVERRIDDEN_BUILDERS)
def test_the_builders_the_estate_overrides_exist_and_take_nothing(builder: str) -> None:
    from deepagents.middleware.filesystem import FilesystemMiddleware

    method = getattr(FilesystemMiddleware, builder, None)
    assert method is not None, (
        f"FilesystemMiddleware.{builder} is gone: DocumentFilesystem's override is never called, and the stock tool "
        "(no grounding blocks, no citations) is bound under our name. Port tools/documents/filesystem.py."
    )
    assert list(inspect.signature(method).parameters) == ["self"]
    source = inspect.getsource(FilesystemMiddleware._create_tools)
    assert f"self.{builder}" in source, f"_create_tools no longer calls {builder}; the override is dead code"


@pytest.mark.parametrize(
    "path",
    [
        "agent.tools.documents.draft_store:DraftBackend",
        "agent.skills.backend:SkillsBackend",
        "agent.tools.documents.filesystem:_DraftRoute",
        "knowledge_layer.estate:EstateBackend",
    ],
)
def test_our_backend_overrides_match_the_protocol(path: str) -> None:
    from deepagents.backends.protocol import BackendProtocol

    module_name, class_name = path.split(":")
    cls = getattr(importlib.import_module(module_name), class_name)
    for name, member in vars(cls).items():
        stock = getattr(BackendProtocol, name, None)
        if name.startswith("_") or not callable(member) or stock is None:
            continue
        ours = set(inspect.signature(member).parameters)
        theirs = set(inspect.signature(stock).parameters)
        assert theirs <= ours, f"{class_name}.{name} lacks {sorted(theirs - ours)} that BackendProtocol.{name} takes"


def test_state_backend_still_reads_through_the_one_hook_the_skills_backend_overrides() -> None:
    from deepagents.backends import StateBackend

    from agent.skills.backend import SkillsBackend
    from agent.skills.models import Skill

    assert callable(getattr(StateBackend, "_read_files", None)), "StateBackend._read_files is gone"
    backend = SkillsBackend((Skill(name="x", description="d", body="b"),))
    assert [e["path"] for e in backend.ls("/").entries or []] == ["/x/"]
    assert backend.glob("**/SKILL.md").matches
    assert backend.download_files(["/x/SKILL.md"])[0].content


def test_skills_middleware_takes_our_template_and_renders_outside_an_agent() -> None:
    from deepagents.middleware.skills import SkillsMiddleware

    from agent.skills.models import Skill
    from agent.skills.runtime import SKILLS_PROMPT
    from agent.skills.runtime import SkillRuntime

    parameters = set(inspect.signature(SkillsMiddleware.__init__).parameters)
    assert {"backend", "sources", "system_prompt"} <= parameters
    for slot in ("{skills_locations}", "{skills_load_warnings}", "{skills_list}"):
        assert slot in SKILLS_PROMPT
    block = SkillRuntime((Skill(name="x", description="the d", body="b"),)).catalog_block() or ""
    assert "- **x**: the d" in block, "the middleware's catalog line changed shape; the skills tests read it"
    assert "/skills/x/SKILL.md" in block


def test_stock_write_overwrites_so_the_draft_refusal_is_ours() -> None:
    from deepagents.backends.store import StoreBackend
    from langgraph.store.memory import InMemoryStore

    backend = StoreBackend(store=InMemoryStore(), namespace=lambda _rt: ("contract",))
    backend.write("/a.md", "one")
    assert backend.write("/a.md", "two").error is None
    assert backend.read("/a.md").file_data["content"] == "two"


async def test_read_file_output_has_the_header_our_draft_description_names() -> None:
    from langgraph.store.memory import InMemoryStore

    from agent.tools.documents.draft_store import DraftBackend
    from agent.tools.documents.tools import draft_tools

    backend = DraftBackend(store=InMemoryStore(), conversation_id="contract")
    await backend.awrite("/drafts/a.md", "# A\nzwei\n")
    read = next(t for t in draft_tools(backend) if t.name == "read_file")
    message = await read.coroutine(file_path="/drafts/a.md", runtime=SimpleNamespace(tool_call_id="c", state={}))
    first, *body = message.content.splitlines()
    assert first.startswith("@@ lines"), f"read_file output changed: {message.content!r}; update _TOOL_DESCRIPTIONS"
    assert body == ["# A", "zwei"], f"read_file body is no longer verbatim: {body!r}; update _TOOL_DESCRIPTIONS"
