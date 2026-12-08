from __future__ import annotations

import inspect
import json
from pathlib import Path
from typing import Any
from typing import get_args

import pytest
from pydantic import BaseModel

from agent.common import files_contract

CONTRACT = json.loads((Path(__file__).parents[4] / "apps/files/openapi.json").read_text(encoding="utf-8"))
SCHEMAS: dict[str, Any] = CONTRACT["components"]["schemas"]
SHAPES = [
    shape
    for _, shape in inspect.getmembers(files_contract, inspect.isclass)
    if issubclass(shape, BaseModel) and shape is not BaseModel
]


def _properties(schema: dict[str, Any]) -> set[str]:
    if "$ref" in schema:
        return _properties(SCHEMAS[schema["$ref"].rsplit("/", 1)[-1]])
    found = set(schema.get("properties", {}))
    for key in ("allOf", "oneOf", "anyOf"):
        for member in schema.get(key, ()):
            found |= _properties(member)
    return found


@pytest.mark.parametrize("shape", SHAPES, ids=lambda shape: shape.__name__)
def test_every_python_shape_reads_only_fields_the_service_writes(shape: type[BaseModel]) -> None:
    assert shape.__name__ in SCHEMAS, f"apps/files/openapi.json has no schema {shape.__name__}"
    assert set(shape.model_fields) <= _properties(SCHEMAS[shape.__name__])


@pytest.mark.parametrize("name", ["Form", "PageKind", "Wanted", "Priority"])
def test_every_python_literal_is_a_value_the_service_knows(name: str) -> None:
    assert set(get_args(getattr(files_contract, name))) <= set(SCHEMAS[name]["enum"])
