from __future__ import annotations

from collections.abc import Callable
from collections.abc import Sequence
from difflib import get_close_matches
from typing import Any

import yaml
from deepagents.backends import StateBackend
from deepagents.backends.protocol import DeleteResult
from deepagents.backends.protocol import EditResult
from deepagents.backends.protocol import FileInfo
from deepagents.backends.protocol import FileUploadResponse
from deepagents.backends.protocol import GlobResult
from deepagents.backends.protocol import GrepResult
from deepagents.backends.protocol import LsResult
from deepagents.backends.protocol import ReadResult
from deepagents.backends.protocol import WriteResult
from deepagents.backends.utils import InvalidGlobPatternError
from deepagents.backends.utils import _glob_search_files
from deepagents.backends.utils import create_file_data
from deepagents.backends.utils import slice_read_response

from agent.common.estate_paths import AGENT_FILE_ROOTS

from .files import SkillFilesUnavailable
from .files import SkillFolders
from .files import manifest
from .legacy_names import skill_name_family
from .legacy_paths import current_skill_path
from .models import SKILL_MD
from .models import Skill
from .models import SkillFile

SKILLS_ROOT = AGENT_FILE_ROOTS["skills"]

RUN_SKILLS_ROOT = "/workspace/skills/"

_READ_ONLY = "the skills mount is read-only"

_LIST_ALL_UNDER = 12
_CLOSEST = 3


def skill_document(skill: Skill) -> str:
    front: dict[str, Any] = {"name": skill.name, "description": skill.description}
    if skill.license:
        front["license"] = skill.license
    if skill.compatibility:
        front["compatibility"] = skill.compatibility
    if skill.allowed_tools:
        front["allowed-tools"] = skill.allowed_tools
    if skill.metadata:
        front["metadata"] = dict(skill.metadata)
    head = yaml.safe_dump(front, allow_unicode=True, sort_keys=False, width=10_000)
    return f"---\n{head}---\n\n{skill.body.strip()}\n"


def skill_path(name: str, file: str = SKILL_MD) -> str:
    return f"/{name}/{file}"


def mounted_path(name: str, file: str = SKILL_MD) -> str:
    return f"{SKILLS_ROOT.rstrip('/')}{skill_path(name, file)}"


def _size(count: int) -> str:
    return f"{count} bytes" if count < 1024 else f"{count / 1024:.1f} KB"


class SkillsBackend(StateBackend):
    def __init__(
        self,
        skills: Sequence[Skill],
        *,
        folders: SkillFolders | None = None,
        on_read: Callable[[Skill], None] | None = None,
        read_suffix: Callable[[Skill], str | None] | None = None,
    ) -> None:
        super().__init__()
        self._by_name = {s.name: s for s in skills}
        documents = {name: skill_document(s) for name, s in self._by_name.items()}
        self._documents = {skill_path(name): create_file_data(text) for name, text in documents.items()}
        self._manifests: dict[str, dict[str, SkillFile]] = {
            name: {entry.path: entry for entry in manifest(s, documents[name])} for name, s in self._by_name.items()
        }
        aliases = {alias: name for name in self._by_name for alias in skill_name_family(name)}
        self._names = {**aliases, **{name: name for name in self._by_name}}
        self._fetched: dict[str, Any] = {}
        self._folders = folders or SkillFolders()
        self._on_read = on_read
        self._read_suffix = read_suffix

    def _read_files(self) -> dict[str, Any]:
        return {**self._documents, **self._fetched}

    def _sizes(self) -> dict[str, int]:
        return {
            skill_path(name, entry.path): entry.size
            for name, files in self._manifests.items()
            for entry in files.values()
        }

    def _locate(self, file_path: str) -> tuple[Skill, str] | None:
        for candidate in dict.fromkeys((file_path, current_skill_path(file_path))):
            head, _, rest = candidate.lstrip("/").partition("/")
            name = self._names.get(head)
            if name is not None and rest:
                return self._by_name[name], rest
        return None

    def _miss(self, file_path: str) -> str:
        shown = f"{SKILLS_ROOT.rstrip('/')}{file_path}"
        names = sorted(self._by_name)
        if not names:
            return f"{shown} does not exist: no skills are offered this turn. Continue without one."
        if len(names) > _LIST_ALL_UNDER:
            asked = file_path.rstrip("/").removesuffix(f"/{SKILL_MD}").rsplit("/", 1)[-1]
            close = get_close_matches(asked, names, n=_CLOSEST, cutoff=0.4)
            if not close:
                return (
                    f"{shown} does not exist, and no skill is named like it. Read a path exactly as the "
                    "Skills section lists it, or continue without a skill."
                )
            names, intro = sorted(close), "The closest skills"
        else:
            intro = "The skills offered this turn"
        listed = ", ".join(mounted_path(name) for name in names)
        return (
            f"{shown} does not exist. {intro}: {listed}. "
            "Call read_file with one of these paths, or continue without one."
        )

    def _miss_in(self, skill: Skill, rest: str) -> str:
        held = ", ".join(sorted(self._manifests[skill.name]))
        return f"{mounted_path(skill.name, rest)} does not exist. The skill {skill.name} holds: {held}."

    def read(self, file_path: str, offset: int = 0, limit: int = 2000) -> ReadResult:
        found = self._locate(file_path)
        if found is None:
            return ReadResult(error=self._miss(file_path))
        skill, rest = found
        if rest == SKILL_MD:
            result = self._read_document(skill, offset, limit)
        else:
            result = self._read_file(skill, rest, offset, limit)
        if result.error is None and self._on_read is not None:
            self._on_read(skill)
        return result

    def _full_document(self, skill: Skill) -> dict[str, Any]:
        held = skill_path(skill.name)
        if skill.body or held in self._fetched:
            return self._fetched.get(held, self._documents[held])
        file_data = create_file_data(self._folders.document(skill))
        self._fetched[held] = file_data
        return file_data

    def _read_document(self, skill: Skill, offset: int, limit: int) -> ReadResult:
        try:
            file_data = self._full_document(skill)
        except SkillFilesUnavailable as exc:
            return ReadResult(error=f"{mounted_path(skill.name)} could not be read: {exc}. Continue without it.")
        suffix = self._read_suffix(skill) if self._read_suffix else None
        if suffix:
            file_data = create_file_data(f"{file_data['content']}\n{suffix}\n")
        return slice_read_response(file_data, offset, limit)

    def _read_file(self, skill: Skill, rest: str, offset: int, limit: int) -> ReadResult:
        entry = self._manifests[skill.name].get(rest)
        if entry is None:
            return ReadResult(error=self._miss_in(skill, rest))
        if not entry.is_text:
            notice = (
                f"{mounted_path(skill.name, rest)} is a binary file ({_size(entry.size)}); use it in execute at "
                f"{RUN_SKILLS_ROOT}{skill.name}/{rest}."
            )
            return ReadResult(file_data=create_file_data(notice))
        try:
            data = self._folders.file(skill, rest)
        except SkillFilesUnavailable as exc:
            return ReadResult(error=f"{mounted_path(skill.name, rest)} could not be read: {exc}. Continue without it.")
        file_data = create_file_data(data.decode("utf-8", errors="replace"))
        self._fetched[skill_path(skill.name, rest)] = file_data
        return slice_read_response(file_data, offset, limit)

    def ls(self, path: str) -> LsResult:
        under = path if path.endswith("/") else path + "/"
        head, _, _ = under.lstrip("/").partition("/")
        if head and head not in self._names:
            under = current_skill_path(under)
            head, _, _ = under.lstrip("/").partition("/")
        if head in self._names and self._names[head] != head:
            under = "/" + self._names[head] + under[len(head) + 1 :]
        files: list[FileInfo] = []
        folders: set[str] = set()
        for file_path, size in self._sizes().items():
            if not file_path.startswith(under):
                continue
            relative = file_path[len(under) :]
            if "/" in relative:
                folders.add(under + relative.split("/", 1)[0] + "/")
            else:
                files.append(FileInfo(path=file_path, is_dir=False, size=size, modified_at=""))
        files.extend(FileInfo(path=folder, is_dir=True, size=0, modified_at="") for folder in sorted(folders))
        return LsResult(entries=sorted(files, key=lambda entry: entry.get("path", "")))

    def glob(self, pattern: str, path: str | None = None) -> GlobResult:
        sizes = self._sizes()
        try:
            found = _glob_search_files({p: create_file_data("") for p in sizes}, pattern, path)
        except InvalidGlobPatternError as exc:
            return GlobResult(error=str(exc))
        if found == "No files found":
            return GlobResult(matches=[])
        return GlobResult(
            matches=[
                FileInfo(path=p, is_dir=False, size=sizes.get(p, 0), modified_at="") for p in sorted(found.split("\n"))
            ]
        )

    def grep(
        self, pattern: str, path: str | None = None, glob: str | None = None, *, max_count: int | None = None
    ) -> GrepResult:
        under = (path or "/").rstrip("/")
        unread: list[str] = []
        for name, skill in self._by_name.items():
            document = skill_path(name)
            if document != under and not document.startswith(under + "/"):
                continue
            try:
                self._full_document(skill)
            except SkillFilesUnavailable:
                unread.append(name)
        found = super().grep(pattern, path, glob, max_count=max_count)
        if unread and not found.error and not found.matches:
            return GrepResult(error=f"No match, but these skills could not be searched: {', '.join(sorted(unread))}.")
        return found

    def write(self, file_path: str, content: str) -> WriteResult:  # noqa: ARG002 - the protocol's shape
        return WriteResult(error=f"Cannot write to {file_path}: {_READ_ONLY}.")

    def edit(
        self,
        file_path: str,
        old_string: str,  # noqa: ARG002 - the protocol's shape
        new_string: str,  # noqa: ARG002
        replace_all: bool = False,  # noqa: ARG002, FBT001, FBT002
    ) -> EditResult:
        return EditResult(error=f"Cannot edit {file_path}: {_READ_ONLY}.")

    def delete(self, file_path: str) -> DeleteResult:
        return DeleteResult(error=f"Cannot delete {file_path}: {_READ_ONLY}.")

    def upload_files(self, files: list[tuple[str, bytes]]) -> list[FileUploadResponse]:
        return [FileUploadResponse(path=path, error="permission_denied") for path, _ in files]
