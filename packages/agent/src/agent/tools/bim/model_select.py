from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

GUID = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")

READY = "ready"

PROJECT_SHELF = "project"

NO_COMPARE_TARGET = "Für einen Vergleich muss die zweite Revision benannt werden."

_STILL_PROCESSING = (
    "Für dieses Projekt wird derzeit ein IFC-Modell verarbeitet. Es steht noch nicht zur Abfrage bereit."
)

_OWN_PENDING = "This project has an IFC model that is still being processed. It is not ready to query yet."

_NO_OWN_MODEL = (
    "This project has no IFC model of its own. The office shelf holds models that belong to no project; "
    "they are read only when named in `params.modelId`."
)


@dataclass(frozen=True)
class Selected:
    model_id: str
    model: dict[str, Any] | None
    has_own_model: bool | None

    def selection(self, project_id: str | None) -> dict[str, Any] | None:
        if self.model is None:
            return None
        return {
            "shelf": self.model.get("shelf"),
            "projectId": project_id,
            "projectHasOwnModel": self.has_own_model,
        }


def describe(model: dict[str, Any]) -> dict[str, Any]:
    totals = (model.get("summary") or {}).get("totals") or {}
    elements = totals.get("elements")
    return {
        "modelId": model.get("id"),
        "filename": model.get("filename"),
        "status": model.get("status"),
        "shelf": model.get("shelf"),
        "elements": elements if elements is not None else model.get("elementCount", 0),
    }


def unresolved(reason: str, message: str, models: list[dict[str, Any]]) -> dict[str, Any]:
    return {"resolved": False, "reason": reason, "message": message, "models": [describe(m) for m in models]}


def _filename(model: dict[str, Any]) -> str:
    return str(model.get("filename") or "").lower()


def ready_models(models: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [model for model in models if model.get("status") == READY]


def _owned(models: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [model for model in models if model.get("shelf") == PROJECT_SHELF]


def _selected(model: dict[str, Any], ready: list[dict[str, Any]]) -> Selected:
    return Selected(str(model["id"]), model, bool(_owned(ready)))


def _not_ready(model: dict[str, Any]) -> dict[str, Any]:
    message = (
        "Dieses IFC-Modell konnte nicht gelesen werden."
        if model.get("status") == "failed"
        else "Dieses IFC-Modell wird derzeit verarbeitet. Es steht noch nicht zur Abfrage bereit."
    )
    return unresolved("not_ready", message, [model])


def _named(ready: list[dict[str, Any]], name: str) -> Selected | dict[str, Any]:
    needle = name.lower()
    exact = [model for model in ready if _filename(model) == needle]
    if exact:
        return _selected(exact[0], ready)
    matches = [model for model in ready if needle in _filename(model)]
    if not matches:
        return unresolved("no_match", f"Kein Modell mit dem Namen „{name}“ gefunden.", ready)
    if len(matches) > 1:
        return unresolved("ambiguous", f"Mehrere Modelle passen auf „{name}“. Bitte eines auswählen.", matches)
    return _selected(matches[0], ready)


def _without_own_model(models: list[dict[str, Any]], ready: list[dict[str, Any]]) -> dict[str, Any]:
    pending = _owned(models)
    if pending:
        return unresolved("not_ready", _OWN_PENDING, pending)
    return unresolved("no_own_model", _NO_OWN_MODEL, ready)


def _default(models: list[dict[str, Any]], ready: list[dict[str, Any]]) -> Selected | dict[str, Any]:
    own = _owned(ready)
    if len(own) == 1:
        return _selected(own[0], ready)
    if not own and ready:
        return _without_own_model(models, ready)
    if not ready:
        reason, message = (
            ("not_ready", _STILL_PROCESSING)
            if models
            else ("no_models", "Für dieses Projekt ist kein IFC-Modell hinterlegt.")
        )
        return unresolved(reason, message, models)
    return unresolved("ambiguous", "Für dieses Projekt gibt es mehrere IFC-Modelle. Bitte eines auswählen.", own)


def pick(models: list[dict[str, Any]], requested: str) -> Selected | dict[str, Any]:
    ready = ready_models(models)
    name = requested.strip()
    if GUID.match(name):
        found = next((model for model in models if model.get("id") == name), None)
        if found is None:
            return Selected(name, None, None)
        return _selected(found, ready) if found.get("status") == READY else _not_ready(found)
    return _named(ready, name) if name else _default(models, ready)


def pick_base(models: list[dict[str, Any]], selected_id: str, name: str) -> str | dict[str, Any]:
    others = [model for model in ready_models(models) if model.get("id") != selected_id]
    needle = name.strip().lower()
    exact = [model for model in others if _filename(model) == needle]
    if exact:
        return str(exact[0]["id"])
    matches = [model for model in others if needle in _filename(model)]
    if len(matches) == 1:
        return str(matches[0]["id"])
    if not matches:
        return unresolved("no_match", f"Keine zweite Revision mit dem Namen „{name}“ gefunden.", ready_models(models))
    return unresolved(
        "ambiguous", f"Mehrere Revisionen passen auf „{name}“. Bitte eindeutig benennen.", ready_models(models)
    )
