from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "ci" / "checks" / "check_patched_dependencies.py"


@pytest.fixture(scope="module")
def checker():
    spec = importlib.util.spec_from_file_location("check_patched_dependencies", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


LOCK = """{
  "packages": {
    "@ifc-lite/renderer": ["@ifc-lite/renderer@8.0.0", "", {}, "sha512-x"],
    "@ifc-lite/renderer/@ifc-lite/geometry": ["@ifc-lite/geometry@9.1.0", "", {}, "sha512-y"],
  }
}
"""


def test_a_patch_keyed_to_the_resolved_version_passes(checker) -> None:
    manifest = {"patchedDependencies": {"@ifc-lite/renderer@8.0.0": "patches/r.patch"}}
    assert checker.stale_patches(manifest, LOCK) == []


def test_a_patch_left_behind_by_a_version_bump_is_named(checker) -> None:
    manifest = {"patchedDependencies": {"@ifc-lite/renderer@7.5.1": "patches/r.patch"}}
    assert checker.stale_patches(manifest, LOCK) == [("@ifc-lite/renderer@7.5.1", "patches/r.patch", "8.0.0")]


def test_a_patch_for_a_nested_dependency_only_is_not_taken_for_the_top_level_one(checker) -> None:
    manifest = {"patchedDependencies": {"@ifc-lite/geometry@9.1.0": "patches/g.patch"}}
    assert checker.stale_patches(manifest, LOCK) == [("@ifc-lite/geometry@9.1.0", "patches/g.patch", None)]
