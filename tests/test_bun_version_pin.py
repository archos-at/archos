import importlib.util
import json
import re
import subprocess
from pathlib import Path

import pytest
import yaml

REPO_ROOT = Path(__file__).resolve().parents[1]
SETUP_BUN = REPO_ROOT / ".github" / "actions" / "setup-bun" / "action.yml"

_IMAGE_TAG = re.compile(r"oven/bun:(\d+\.\d+\.\d+)")


def _pinned() -> str:
    match = re.search(r'default:\s*"(\d+\.\d+\.\d+)"', SETUP_BUN.read_text(encoding="utf-8"))
    assert match, f"{SETUP_BUN} declares no exact default Bun version"
    return match.group(1)


def _dockerfiles() -> list[Path]:
    listed = subprocess.run(
        ["git", "ls-files", "-z", "--", "*Dockerfile*"], cwd=REPO_ROOT, capture_output=True, check=True
    ).stdout.decode("utf-8")
    return sorted(REPO_ROOT / name for name in listed.split("\0") if name and (REPO_ROOT / name).is_file())


def test_the_images_copy_bun_from_somewhere() -> None:
    tagged = [path for path in _dockerfiles() if _IMAGE_TAG.search(path.read_text(encoding="utf-8"))]
    assert tagged, "no Dockerfile copies Bun from an oven/bun image; this test would assert nothing"


@pytest.mark.parametrize("dockerfile", _dockerfiles(), ids=lambda p: str(p.relative_to(REPO_ROOT)))
def test_every_image_copies_the_pinned_bun(dockerfile: Path) -> None:
    pinned = _pinned()
    for version in _IMAGE_TAG.findall(dockerfile.read_text(encoding="utf-8")):
        assert version == pinned, (
            f"{dockerfile.relative_to(REPO_ROOT)} copies Bun {version}, but setup-bun pins {pinned}. "
            "Bump both in the same change."
        )


def test_the_session_hook_reads_the_pin_rather_than_naming_one() -> None:
    hook = (REPO_ROOT / ".claude" / "hooks" / "session-start.sh").read_text(encoding="utf-8")
    assert ".github/actions/setup-bun/action.yml" in hook, "the session hook no longer installs the pinned Bun"
    assert not re.search(r"bun@\d", hook), "the session hook names a Bun version instead of reading setup-bun's"


WORKSPACE_PACKAGE = REPO_ROOT / "apps" / "workspace" / "package.json"
_CANARY_RUNNER = re.compile(r"bunx bun@(\d+)\.(\d+)\.(\d+)-canary\.[\d.]+ test")


def test_the_canary_test_runner_goes_once_a_stable_bun_carries_it() -> None:
    """`bun test` runs on a canary until a release ships what the suite uses (ADR-0103)."""
    runner = json.loads(WORKSPACE_PACKAGE.read_text(encoding="utf-8"))["scripts"]["test:specs"]
    canary = _CANARY_RUNNER.search(runner)
    if not canary:
        return
    base = tuple(int(part) for part in canary.groups())
    pinned = tuple(int(part) for part in _pinned().split("."))
    assert pinned <= base, (
        f"setup-bun pins Bun {_pinned()}, a release after the canary `test:specs` runs ({runner}). "
        "Run `bun test` on the pinned Bun: `test:specs` becomes `TZ=UTC bun test`."
    )


def _bump():
    spec = importlib.util.spec_from_file_location("bump_spec_bun", REPO_ROOT / "scripts" / "bump_spec_bun.py")
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


def test_the_vitest_types_come_from_the_runners_bun() -> None:
    """`bun-types` types the specs' `vitest` imports, so it moves with the Bun that runs them."""
    package = json.loads(WORKSPACE_PACKAGE.read_text(encoding="utf-8"))
    problem = _bump().mismatch(package["scripts"]["test:specs"], package["devDependencies"]["bun-types"], _pinned())
    assert problem is None, problem


def test_the_half_bump_of_2307_fails_and_names_the_fix() -> None:
    """Dependabot's 9d0fa6eeba moved bun-types to the 2026-11-29 canary while the specs still ran 2026-11-26's."""
    problem = _bump().mismatch(
        "TZ=UTC bunx bun@1.4.5-canary.20261126.1 test --timeout=50000", "1.4.5-canary.20261129T141056", "1.4.5"
    )
    assert problem is not None
    assert "20261129" in problem and "20261126" in problem
    assert "task workspace:bun:bump" in problem


def test_a_stable_runner_wants_the_pinned_types() -> None:
    bump = _bump()
    assert bump.mismatch("TZ=UTC bun test", "1.4.5", "1.4.5") is None
    assert "task workspace:bun:bump" in bump.mismatch("TZ=UTC bun test", "1.4.6", "1.4.5")


def test_types_of_another_base_version_still_match_the_canary_of_their_day() -> None:
    assert _bump().mismatch("bunx bun@1.4.5-canary.20261212.1 test", "1.5.0-canary.20261212T140904", "1.4.5") is None


def test_the_bump_picks_the_newest_day_both_packages_published() -> None:
    bun = ["1.4.5", "1.4.5-canary.20261212.1", "1.4.5-canary.20261213.1", "1.4.5-canary.20261213.2"]
    types = ["1.4.5", "1.5.0-canary.20261212T140904", "1.4.5-canary.20261211T141212"]
    assert _bump().pick(bun, types, None) == ("1.4.5-canary.20261212.1", "1.5.0-canary.20261212T140904")
    types.append("1.5.0-canary.20261213T141105")
    assert _bump().pick(bun, types, None) == ("1.4.5-canary.20261213.2", "1.5.0-canary.20261213T141105")
    assert _bump().pick(bun, types, "20261212") == ("1.4.5-canary.20261212.1", "1.5.0-canary.20261212T140904")


def test_the_bump_rewrites_runner_and_types_together() -> None:
    text = WORKSPACE_PACKAGE.read_text(encoding="utf-8")
    moved = json.loads(_bump().rewrite(text, "1.4.5-canary.20261213.1", "1.5.0-canary.20261213T141105"))
    assert moved["scripts"]["test:specs"] == "TZ=UTC bunx bun@1.4.5-canary.20261213.1 test --isolate --timeout=50000"
    assert moved["devDependencies"]["bun-types"] == "1.5.0-canary.20261213T141105"


DEPENDABOT = REPO_ROOT / ".github" / "dependabot.yml"


def test_dependabot_never_bumps_bun_types() -> None:
    config = yaml.safe_load(DEPENDABOT.read_text(encoding="utf-8"))
    workspace = next(update for update in config["updates"] if update["directory"] == "/apps/workspace")
    rules = [rule for rule in workspace.get("ignore", []) if rule["dependency-name"] == "bun-types"]
    assert rules == [{"dependency-name": "bun-types"}], (
        f"dependabot.yml ignores bun-types for /apps/workspace as {rules}: ignore every version "
        '(`- dependency-name: "bun-types"` alone), so only `task workspace:bun:bump` moves it, with the runner.'
    )
