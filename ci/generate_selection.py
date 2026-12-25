from __future__ import annotations

import json
import re
import subprocess
from collections import defaultdict
from collections.abc import Iterable
from collections.abc import Sequence
from dataclasses import dataclass
from functools import cached_property
from pathlib import Path

import pr_selection
import python_imports
import verify_plan
import yaml

ROOT = pr_selection.ROOT
HOOKS = ROOT / ".pre-commit-config.yaml"
MODULES_OF = "apps/workspace/scripts/modules-of.mjs"

EVERY_STEP = (
    "scripts/generate/all.py",
    "ci/generate_selection.py",
    "ci/file_recorder/**",
    "ci/loaded_agent.py",
    "ci/pr_selection.py",
    "ci/python_imports.py",
    "ci/verify_plan.py",
    "ci/checks/repo_files.py",
    "Taskfile.yml",
    "taskfiles/repo.yml",
    ".tool-versions",
    ".node-version",
)
EVERY_PYTHON_STEP = ("uv.lock", "pyproject.toml", "**/pyproject.toml")
EVERY_NODE_STEP = ("apps/workspace/package.json", "apps/workspace/bun.lock")
EVERY_SPEC = (*pr_selection.UI_FULL, "apps/workspace/scripts/blast-radius.mjs", MODULES_OF)
PACKAGE_CONFIG = ("configs/**",)

TEXT_IMPORT = re.compile(r"\b(?:from|import)\s+([a-z_][\w.]*)")
STARTS_A_PROCESS = re.compile(r"\bsubprocess\b|\bsys\.executable\b")
UI_MODULE = re.compile(r"\.(?:[cm]?[jt]sx?|json|css)$")


def changed_paths(base: str) -> list[str] | None:
    merge_base = verify_plan.merge_base_of(base)
    if merge_base is None:
        return None
    listings = (
        ("diff", "--name-only", "--no-renames", "-z", merge_base),
        ("ls-files", "--others", "--exclude-standard", "-z"),
    )
    return sorted({path for listing in listings for path in pr_selection._git(*listing).split("\0") if path})


def agent_skills_reached(changed: Sequence[str]) -> bool:
    return "skills" in verify_plan.tiers_for(list(changed), verify_plan.load_filters())


def declared_by_hooks(config: str) -> list[tuple[str, re.Pattern[str]]]:
    hooks = [hook for repo in yaml.safe_load(config)["repos"] for hook in repo["hooks"]]
    return [(hook["entry"], re.compile(hook["files"])) for hook in hooks if "entry" in hook and "files" in hook]


def disk_inputs(spec: str) -> tuple[str, ...] | None:
    looks = (pr_selection.READS_DISK, pr_selection.DISK_INPUTS, pr_selection.SPAWNS)
    return pr_selection.declared_inputs(spec) if any(look.search(spec) for look in looks) else ()


@dataclass(frozen=True)
class PythonReads:
    program: str
    texts: dict[str, str]
    modules: frozenset[str]
    runs_package_code: bool
    declared: re.Pattern[str] | None
    opaque: bool

    def reached_by(self, path: str, module: str | None, in_a_package: bool) -> bool:
        if self.opaque or path in self.texts or module in self.modules:
            return True
        if self.declared is not None and self.declared.search(path):
            return True
        if self.runs_package_code and (in_a_package or pr_selection._matches(path, PACKAGE_CONFIG)):
            return True
        if Path(path).name == "conftest.py":
            return Path(path).parent in Path(self.program).parents
        return not path.endswith(".py") and any(
            pr_selection._reads(path, file, text) for file, text in self.texts.items()
        )


class StepInputs:
    def __init__(self, programs: Sequence[str]) -> None:
        self.programs = tuple(programs)
        self._python: dict[str, PythonReads] = {}

    @cached_property
    def _sources(self) -> dict[str, str]:
        return python_imports.tracked_python(ROOT)

    @cached_property
    def _roots(self) -> list[str]:
        return python_imports.import_roots(ROOT)

    def _in_a_package(self, path: str) -> bool:
        return any(root.endswith("/src") and path.startswith(f"{root}/") for root in self._roots)

    @cached_property
    def _files_of(self) -> dict[str, set[str]]:
        files: dict[str, set[str]] = defaultdict(set)
        for path in self._sources:
            files[python_imports.module_name(path, self._roots) or ""].add(path)
        return files

    @cached_property
    def _hooks(self) -> list[tuple[str, re.Pattern[str]]]:
        return declared_by_hooks(HOOKS.read_text(encoding="utf-8"))

    def _declared(self, program: str) -> re.Pattern[str] | None:
        return next((files for entry, files in self._hooks if program in entry), None)

    def _imported(self, start: Iterable[str]) -> tuple[dict[str, str], set[str], bool]:
        texts: dict[str, str] = {}
        modules: set[str] = set()
        runs_package_code = False
        pending = list(start)
        while pending:
            path = pending.pop()
            if path in texts:
                continue
            if self._in_a_package(path):
                runs_package_code = True
                continue
            texts[path] = source = self._sources[path]
            module = python_imports.module_name(path, self._roots) or ""
            now, later = python_imports.imports(source, module, path.endswith("__init__.py"))
            named = {*now, *later, *TEXT_IMPORT.findall(source), *python_imports._prefixes(module)}
            modules |= named
            pending += [file for name in named for file in self._files_of.get(name, ())]
        return texts, modules, runs_package_code

    def _python_reads(self, program: str) -> PythonReads:
        if program not in self._python:
            own, *_ = self._imported([program])
            tests = Path(program).name.startswith("test_")
            conftests = python_imports._conftests(program, set(self._sources)) if tests else []
            texts, modules, runs_package_code = self._imported([program, *conftests])
            unseen = any(
                STARTS_A_PROCESS.search(text) or pr_selection.READS_THE_TREE.search(text)
                for path, text in own.items()
                if path != pr_selection.MEASURED_CHILD
            )
            declared = self._declared(program)
            self._python[program] = PythonReads(
                program=program,
                texts=texts,
                modules=frozenset(modules),
                runs_package_code=runs_package_code,
                declared=declared,
                opaque=unseen and declared is None,
            )
        return self._python[program]

    @cached_property
    def _spec_modules(self) -> dict[str, set[str]] | None:
        specs = [program for program in self.programs if _is_spec(program)]
        done = subprocess.run(["node", MODULES_OF, *specs], cwd=ROOT, capture_output=True, text=True, check=False)
        if done.returncode != 0:
            error = next((line for line in done.stderr.splitlines() if "ERROR" in line), "node failed")
            print(f"The UI's module graph cannot be built, so every spec counts as reached: {error}")
            return None
        return {spec: set(modules) for spec, modules in json.loads(done.stdout).items()}

    @cached_property
    def _spec_disk_inputs(self) -> pr_selection.DiskReaders:
        return {
            program: disk_inputs((ROOT / program).read_text(encoding="utf-8"))
            for program in self.programs
            if _is_spec(program)
        }

    def _spec_reached_by(self, spec: str, path: str) -> bool:
        on_disk = self._spec_disk_inputs[spec]
        if on_disk is None or pr_selection._matches(path, (*EVERY_SPEC, *on_disk)):
            return True
        if path.endswith(".py"):
            return False
        if UI_MODULE.search(path) and not _is_spec(path) and not (ROOT / path).exists():
            return True
        return self._spec_modules is None or path in self._spec_modules[spec]

    def _node_step_reached_by(self, program: str, path: str) -> bool:
        declared = self._declared(program)
        return declared is None or bool(declared.search(path)) or pr_selection._matches(path, EVERY_NODE_STEP)

    def reaches(self, path: str, program: str) -> bool:
        if path == program or pr_selection._matches(path, EVERY_STEP):
            return True
        if _is_spec(program):
            return self._spec_reached_by(program, path)
        if program.endswith(".py"):
            if pr_selection._matches(path, EVERY_PYTHON_STEP):
                return True
            module = python_imports.module_name(path, self._roots) if path.endswith(".py") else None
            return self._python_reads(program).reached_by(path, module, self._in_a_package(path))
        return self._node_step_reached_by(program, path)

    def reached_by(self, changed: Iterable[str]) -> set[str]:
        paths = list(changed)
        return {program for program in self.programs if any(self.reaches(path, program) for path in paths)}


def _is_spec(program: str) -> bool:
    return program.endswith((".spec.ts", ".spec.tsx"))
