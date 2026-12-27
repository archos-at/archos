from __future__ import annotations

import json
from functools import cache
from typing import Annotated
from typing import Any

from pydantic import BaseModel
from pydantic import ConfigDict
from pydantic import WithJsonSchema
from pydantic import create_model


def model_of(tool: str, schema: dict[str, Any]) -> type[BaseModel]:
    return _model_of(tool, json.dumps(schema, sort_keys=True))


@cache
def _model_of(tool: str, written: str) -> type[BaseModel]:
    schema = json.loads(written)
    required = set(schema.get("required") or [])
    fields: dict[str, Any] = {
        key: (Annotated[Any, WithJsonSchema(part)], ...)
        if key in required
        else (Annotated[Any, WithJsonSchema(part)], None)
        for key, part in (schema.get("properties") or {}).items()
    }
    return create_model(tool, __config__=ConfigDict(extra="forbid"), **fields)
