from __future__ import annotations

import importlib.util
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]


def test_the_builder_imports_and_reads_the_catalog():
    spec = importlib.util.spec_from_file_location(
        "build_ris_catalog", REPO_ROOT / "scripts/reference-data/build_ris_catalog.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module._nr.reset_registry_cache()
    registry = module._nr.load_registry(str(module.NORMS_ROOT))
    ids = {entry.id for entry in registry.entries}
    assert {"bo-wien", "bo-sbg", "baupolg-sbg"} <= ids
