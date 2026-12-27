from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

GUID = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")

READY = "ready"
FAILED = "failed"

PROJECT_SHELF = "project"

NO_COMPARE_TARGET = "Für einen Vergleich muss die zweite Revision benannt werden."

_STILL_PROCESSING = (
    "Für dieses Projekt wird derzeit ein IFC-Modell verarbeitet. Es steht noch nicht zur Abfrage bereit."
)

_NONE_READABLE = (
    "Für dieses Projekt konnte kein IFC-Modell gelesen werden. "
    "Die Datei muss neu exportiert und noch einmal hochgeladen werden."
)

_OWN_PENDING = "This project has an IFC model that is still being processed. It is not ready to query yet."

_OWN_FAILED = "This project has an IFC model that could not be read. The file has to be exported and uploaded again."

_NO_OWN_MODEL = (
    "This project has no IFC model of its own. The office shelf holds models that belong to no project; "
    "they are read only when named in `params.modelId`."
)


@dataclass(frozen=True)
class Selected:
    model_id: str
    model: dict[str, Any] | None
    has_own_model: bool | None
    others: int = 0

    def selection(self, project_id: str | None) -> dict[str, Any] | None:
        if self.model is None:
            return None
        return {
            "shelf": self.model.get("shelf"),
            "projectId": project_id,
            "projectHasOwnModel": self.has_own_model,
            "chosenFromSeveral": self.others > 0,
            "filename": self.model.get("filename"),
            "modelId": self.model.get("id"),
            "updatedAt": self.model.get("updatedAt"),
        }


def describe(model: dict[str, Any]) -> dict[str, Any]:
    totals = (model.get("summary") or {}).get("totals") or {}
    elements = totals.get("elements")
    return {
        "modelId": model.get("id"),
        "filename": model.get("filename"),
        "status": model.get("status"),
        "shelf": model.get("shelf"),
        "updatedAt": model.get("updatedAt"),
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


def _selected(model: dict[str, Any], ready: list[dict[str, Any]], others: int = 0) -> Selected:
    return Selected(str(model["id"]), model, bool(_owned(ready)), others)


def _candidate(model: dict[str, Any]) -> str:
    where = "office shelf" if model.get("shelf") == "office" else "this project"
    when = str(model.get("updatedAt") or "")[:10]
    return f"{model.get('filename')} (modelId {model.get('id')}, {where}{', ' + when if when else ''})"


def _choice_message(name: str, matches: list[dict[str, Any]]) -> str:
    listed = "; ".join(_candidate(model) for model in matches[:10])
    return (
        f"Mehrere Modelle passen auf „{name}“: {listed}. Bitte eines auswählen. Next call: repeat with "
        "`params.modelId` set to one of these ids, or to `project:<file name>` or `office:<file name>` to "
        "choose by where it lives."
    )


def _others(models: list[dict[str, Any]], needle: str) -> int:
    return sum(1 for model in models if needle in _filename(model))


def _scoped(models: list[dict[str, Any]], name: str) -> tuple[list[dict[str, Any]], str]:
    scope, _, rest = name.partition(":")
    shelf = {"project": PROJECT_SHELF, "office": "office"}.get(scope.strip().lower())
    if shelf is None or not rest.strip():
        return models, name
    return [model for model in models if model.get("shelf") == shelf], rest.strip()


def _all_failed(models: list[dict[str, Any]]) -> bool:
    return all(model.get("status") == FAILED for model in models)


def _not_ready(model: dict[str, Any]) -> dict[str, Any]:
    message = (
        "Dieses IFC-Modell konnte nicht gelesen werden."
        if model.get("status") == FAILED
        else "Dieses IFC-Modell wird derzeit verarbeitet. Es steht noch nicht zur Abfrage bereit."
    )
    return unresolved("not_ready", message, [model])


def _matching(models: list[dict[str, Any]], name: str) -> tuple[list[dict[str, Any]], bool]:
    needle = name.lower()
    exact = [model for model in models if _filename(model) == needle]
    if exact:
        return exact, True
    return [model for model in models if needle in _filename(model)], False


def _unready(
    models: list[dict[str, Any]], name: str, matches: list[dict[str, Any]], exact: bool
) -> dict[str, Any] | None:
    held, held_exact = _matching([model for model in models if model.get("status") != READY], name)
    return _not_ready(held[0]) if held and (not matches or held_exact and not exact) else None


def _named(models: list[dict[str, Any]], ready: list[dict[str, Any]], name: str) -> Selected | dict[str, Any]:
    scoped, bare = _scoped(ready, name)
    matches, exact = _matching(scoped, bare)
    unready = _unready(_scoped(models, name)[0], bare, matches, exact)
    if unready:
        return unready
    if not matches:
        return unresolved("no_match", f"Kein Modell mit dem Namen „{bare}“ gefunden.", ready)
    if len(matches) > 1:
        return unresolved("ambiguous", _choice_message(bare, matches), matches)
    return _selected(matches[0], ready, _others(scoped, bare.lower()) - 1 if exact else 0)


def _without_own_model(models: list[dict[str, Any]], ready: list[dict[str, Any]]) -> dict[str, Any]:
    pending = _owned(models)
    if pending:
        return unresolved("not_ready", _OWN_FAILED if _all_failed(pending) else _OWN_PENDING, pending)
    return unresolved("no_own_model", _NO_OWN_MODEL, ready)


def _default(models: list[dict[str, Any]], ready: list[dict[str, Any]]) -> Selected | dict[str, Any]:
    own = _owned(ready)
    if len(own) == 1:
        return _selected(own[0], ready)
    if not own and ready:
        return _without_own_model(models, ready)
    if not ready:
        reason, message = (
            ("not_ready", _NONE_READABLE if _all_failed(models) else _STILL_PROCESSING)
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
    return _named(models, ready, name) if name else _default(models, ready)


def _base_choice_message(name: str, matches: list[dict[str, Any]]) -> str:
    listed = "; ".join(_candidate(model) for model in matches[:10])
    return (
        f"Mehrere Revisionen passen auf „{name}“: {listed}. Bitte eindeutig benennen. Next call: repeat with "
        "`body.baseModelId` set to one of these ids, or to `project:<file name>` or `office:<file name>`."
    )


def pick_base(models: list[dict[str, Any]], selected_id: str, name: str) -> str | dict[str, Any]:
    scoped, bare = _scoped([model for model in models if model.get("id") != selected_id], name.strip())
    matches, exact = _matching(ready_models(scoped), bare)
    unready = _unready(scoped, bare, matches, exact)
    if unready:
        return unready
    if not matches:
        return unresolved("no_match", f"Keine zweite Revision mit dem Namen „{bare}“ gefunden.", ready_models(models))
    if len(matches) > 1:
        return unresolved("ambiguous", _base_choice_message(bare, matches), matches)
    return str(matches[0]["id"])
