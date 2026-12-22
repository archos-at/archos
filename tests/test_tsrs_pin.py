import json
import re
from pathlib import Path

from repo_files import repo_files

REPO_ROOT = Path(__file__).resolve().parents[1]
_EXACT = re.compile(r"^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$")


def _package_manifests() -> list[Path]:
    return [REPO_ROOT / name for name in repo_files(REPO_ROOT, "*package.json")]


def _tsrs_versions() -> dict[str, str]:
    found = {}
    for manifest in _package_manifests():
        data = json.loads(manifest.read_text(encoding="utf-8"))
        for section in ("dependencies", "devDependencies"):
            version = data.get(section, {}).get("tsrs")
            if version:
                found[str(manifest.relative_to(REPO_ROOT))] = version
    return found


def test_the_type_checked_packages_depend_on_tsrs() -> None:
    assert len(_tsrs_versions()) >= 4, f"tsrs is a dependency of only {sorted(_tsrs_versions())}"


def test_every_package_pins_one_exact_tsrs() -> None:
    versions = _tsrs_versions()
    loose = {path: v for path, v in versions.items() if not _EXACT.match(v)}
    assert not loose, f"tsrs must be pinned exactly (semver sorts tsrs10 before tsrs9): {loose}"
    assert len(set(versions.values())) == 1, f"packages pin different tsrs versions; bump all together: {versions}"


def test_no_script_runs_bun_check() -> None:
    for manifest in _package_manifests():
        scripts = json.loads(manifest.read_text(encoding="utf-8")).get("scripts", {})
        for name, command in scripts.items():
            assert "bun check" not in command, (
                f"{manifest.relative_to(REPO_ROOT)} script {name!r} runs `bun check`; type check with "
                "`tsrs --noEmit --fast` (ADR-0209)"
            )
