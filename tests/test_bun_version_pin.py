import json
import re
from pathlib import Path

import pytest
import yaml
from repo_files import repo_files

REPO_ROOT = Path(__file__).resolve().parents[1]
SETUP_BUN = REPO_ROOT / ".github" / "actions" / "setup-bun" / "action.yml"

_IMAGE_TAG = re.compile(r"oven/bun:(\d+\.\d+\.\d+)")


def _pinned() -> str:
    match = re.search(r'default:\s*"(\d+\.\d+\.\d+)"', SETUP_BUN.read_text(encoding="utf-8"))
    assert match, f"{SETUP_BUN} declares no exact default Bun version"
    return match.group(1)


def _dockerfiles() -> list[Path]:
    return [REPO_ROOT / name for name in repo_files(REPO_ROOT, "*Dockerfile*")]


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


def _workspace_package() -> dict:
    return json.loads(WORKSPACE_PACKAGE.read_text(encoding="utf-8"))


def test_the_specs_run_on_the_pinned_bun() -> None:
    runner = _workspace_package()["scripts"]["test:specs"]
    assert re.search(r"(^|&& )([A-Z_]+=\S+ )*bun test ", runner), (
        f"`test:specs` is `{runner}`: run the specs with `bun test`, on the Bun setup-bun pins, "
        "not on one bunx fetches."
    )


def test_the_vitest_types_are_the_pinned_bun() -> None:
    """`bun-types` types the specs' `vitest` imports, so it moves with the Bun that runs them."""
    bun_types = _workspace_package()["devDependencies"]["bun-types"]
    assert bun_types == _pinned(), (
        f"bun-types is {bun_types}, but setup-bun pins Bun {_pinned()}: "
        f"set bun-types in apps/workspace/package.json to {_pinned()} and run `bun install` there."
    )


DEPENDABOT = REPO_ROOT / ".github" / "dependabot.yml"


def test_dependabot_never_bumps_bun_types() -> None:
    config = yaml.safe_load(DEPENDABOT.read_text(encoding="utf-8"))
    workspace = next(update for update in config["updates"] if update["directory"] == "/apps/workspace")
    rules = [rule for rule in workspace.get("ignore", []) if rule["dependency-name"] == "bun-types"]
    assert rules == [{"dependency-name": "bun-types"}], (
        f"dependabot.yml ignores bun-types for /apps/workspace as {rules}: ignore every version "
        '(`- dependency-name: "bun-types"` alone), so it moves only with the setup-bun pin.'
    )
