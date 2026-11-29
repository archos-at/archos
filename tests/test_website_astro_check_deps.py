import json
import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
WEBSITE = REPO_ROOT / "apps" / "website"


def _load_bun_lock(path: Path) -> dict:
    return json.loads(re.sub(r",(\s*[}\]])", r"\1", path.read_text(encoding="utf-8")))


def test_astro2tsx_pins_the_emnapi_runtime_next_to_its_core() -> None:
    package = json.loads((WEBSITE / "package.json").read_text(encoding="utf-8"))
    override = (package.get("overrides") or {}).get("@astrojs/astro2tsx")
    assert override, (
        "apps/website/package.json must override @astrojs/astro2tsx. "
        "The language server's range still allows 0.1.3, which does not pin @emnapi/runtime, "
        "and astro check then dies with 'this.bridge.setLastError is not a function'."
    )
    entry = _load_bun_lock(WEBSITE / "bun.lock")["packages"]["@astrojs/astro2tsx"]
    ident, meta = entry[0], entry[2]
    assert ident == f"@astrojs/astro2tsx@{override}"
    dependencies = meta["dependencies"]
    core = dependencies.get("@emnapi/core")
    runtime = dependencies.get("@emnapi/runtime")
    assert core and core == runtime, (
        f"{ident} declares @emnapi/core {core!r} and @emnapi/runtime {runtime!r}. "
        "astro check loads @astrojs/astro2tsx, which instantiates its wasm compiler through "
        "@emnapi/core. Without a runtime pinned to that same core, bun hoists @emnapi/runtime "
        "2.x from rolldown's wasm binding and astro check dies with "
        "'this.bridge.setLastError is not a function'. Pin @astrojs/astro2tsx in "
        "apps/website/package.json overrides to a release that depends on both at one version."
    )
