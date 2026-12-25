from __future__ import annotations

from collections.abc import Iterable
from collections.abc import Sequence

from .model import SpatialModel


def _classes_present(model: SpatialModel) -> list[str]:
    try:
        return sorted({element.is_a() for element in model.file.by_type("IfcProduct")})
    except RuntimeError:
        return []


def _intersect(classes: Iterable[str], present: Sequence[str]) -> list[str]:
    available = {name.lower() for name in present}
    return [name for name in classes if name.lower() in available]
