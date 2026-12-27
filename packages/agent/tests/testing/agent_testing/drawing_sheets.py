"""Drawing sheets of one ground floor, drawn by their generator (tests/fixtures/drawing_sheets) into a test's folder."""

from __future__ import annotations

import importlib.util
import sys
from functools import cache
from pathlib import Path
from types import ModuleType

GENERATOR = Path(__file__).resolve().parents[5] / "tests" / "fixtures" / "drawing_sheets" / "generate_fixture.py"


@cache
def generator() -> ModuleType:
    spec = importlib.util.spec_from_file_location("drawing_sheets_fixture", GENERATOR)
    assert spec is not None and spec.loader is not None, GENERATOR
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def floor_plan(folder: Path, index: str) -> bytes:
    """Our own ground floor plan, Index B or C."""
    path = folder / f"EG_Grundriss_Index_{index}.pdf"
    generator().floor_plan(path, index)
    return path.read_bytes()


def engineer_plan(folder: Path) -> bytes:
    """The structural engineer's opening plan: WD 01 to WD 07, each a crossed box with its tag and size."""
    path = folder / "TWP_Durchbrueche_EG.pdf"
    generator().engineer_plan(path)
    return path.read_bytes()
