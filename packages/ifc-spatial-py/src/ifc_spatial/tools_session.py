from __future__ import annotations

import os
from collections.abc import Callable
from typing import Any

from ifc_spatial.tools_helpers import _lower
from ifc_spatial.tools_helpers import _short
from ifc_spatial.tools_types import ToolError

from .briefing import briefing as build_briefing
from .briefing import content_hash
from .briefing import render_briefing
from .cache import SpatialCache
from .model import SpatialModel
from .model import UnknownElementError
from .model import WrongKindError


def _model_table() -> tuple[Callable[[SpatialModel], str], Callable[[Any], SpatialModel]]:

    models: dict[str, SpatialModel] = {}

    def register(model: SpatialModel) -> str:
        digest = content_hash(model)
        models[digest] = model
        return digest

    def resolve(raw: Any) -> SpatialModel:
        key = str(raw or "").strip().lower()
        if not key:
            raise ToolError("model fehlt — zuerst open_model aufrufen")
        exact = models.get(key)
        if exact is not None:
            return exact
        if len(key) >= 8:
            matches = [h for h in models if h.startswith(key)]
            if len(matches) == 1:
                return models[matches[0]]
            if len(matches) > 1:
                raise ToolError(f'model "{key}" ist mehrdeutig ({len(matches)} Treffer) — mehr Stellen angeben')
        offen = ", ".join(_short(h) for h in models) or "keines"
        raise ToolError(f'model "{key}" ist nicht geöffnet — open_model aufrufen. Offen: {offen}')

    return register, resolve


def run(fn: Callable[[], Any]) -> Any:
    try:
        return fn()
    except UnknownElementError as error:
        raise ToolError(f"{error} — GlobalId mit find_elements prüfen") from None
    except WrongKindError as error:
        raise ToolError(str(error)) from None


def open_model(cache: SpatialCache, register: Callable[[SpatialModel], str], args: dict[str, Any]) -> Any:
    source = str(args.get("path") or "").strip()
    try:
        if not source:
            raise ToolError("Eine Quelle angeben: path")
        if not os.path.isfile(source):
            raise ToolError(f'Datei nicht gefunden: "{source}"')
        model = cache.load(source)
    except ToolError:
        raise
    except Exception as error:  # noqa: BLE001
        raise ToolError(f"Modell konnte nicht geöffnet werden: {error}") from error
    return {"contentHash": register(model)}


def briefing_op(resolve: Callable[[Any], SpatialModel], args: dict[str, Any]) -> Any:
    model = resolve(args.get("model"))
    if _lower(args.get("format")) == "json":
        return build_briefing(model).to_dict()
    return {"briefing": render_briefing(model)}
