from __future__ import annotations

from collections.abc import Callable
from functools import partial
from typing import Any

from ifc_spatial.tools_analysis import draw
from ifc_spatial.tools_analysis import envelope_op
from ifc_spatial.tools_analysis import fire_op
from ifc_spatial.tools_analysis import light_incidence
from ifc_spatial.tools_analysis import overhang
from ifc_spatial.tools_analysis import sun_position
from ifc_spatial.tools_analysis import view
from ifc_spatial.tools_constants import MEASURE_EXPENSIVE  # noqa: F401
from ifc_spatial.tools_constants import MEASURE_FN  # noqa: F401
from ifc_spatial.tools_constants import MEASURE_HEADLINE  # noqa: F401
from ifc_spatial.tools_constants import MEASURE_SUBJECT  # noqa: F401
from ifc_spatial.tools_constants import MEASURES
from ifc_spatial.tools_constants import RELATION_FN  # noqa: F401
from ifc_spatial.tools_helpers import _jsonable
from ifc_spatial.tools_inspect import element
from ifc_spatial.tools_inspect import element_profile
from ifc_spatial.tools_inspect import find_elements
from ifc_spatial.tools_inspect import relations
from ifc_spatial.tools_inspect import room_inventory
from ifc_spatial.tools_inspect import shopping_list
from ifc_spatial.tools_measure import clearance
from ifc_spatial.tools_measure import distance
from ifc_spatial.tools_measure import measure
from ifc_spatial.tools_measure import storey_heights_op
from ifc_spatial.tools_measure import survey
from ifc_spatial.tools_session import _model_table
from ifc_spatial.tools_session import briefing_op
from ifc_spatial.tools_session import open_model
from ifc_spatial.tools_types import ToolDef
from ifc_spatial.tools_types import ToolError

from .cache import SpatialCache
from .model import SpatialModel
from .model import UnknownElementError
from .model import WrongKindError

_HANDLERS: dict[str, Callable[[Callable[[Any], SpatialModel], dict[str, Any]], Any]] = {
    "briefing": briefing_op,
    "find_elements": find_elements,
    "element": element,
    "relations": relations,
    "measure": measure,
    "survey": survey,
    "element_profile": element_profile,
    "distance": distance,
    "clearance": clearance,
    "fire": fire_op,
    "envelope": envelope_op,
    "shopping_list": shopping_list,
    "view": view,
    "draw": draw,
    "overhang": overhang,
    "light_incidence": light_incidence,
    "sun_position": sun_position,
    "storey_heights": storey_heights_op,
    "room_inventory": room_inventory,
}


def create_tools(cache: SpatialCache | None = None) -> list[ToolDef]:
    cache = cache or SpatialCache()
    register, resolve = _model_table()

    return [
        ToolDef(name="open_model", handler=partial(open_model, cache, register)),
        *(ToolDef(name=name, handler=partial(handler, resolve)) for name, handler in _HANDLERS.items()),
    ]


def call(tools: list[ToolDef], name: str, args: dict[str, Any]) -> Any:
    for tool in tools:
        if tool.name == name:
            try:
                return _jsonable(tool.handler(args))
            except UnknownElementError as error:
                raise ToolError(f"{error} — GlobalId mit find_elements prüfen") from None
            except WrongKindError as error:
                raise ToolError(str(error)) from None
    raise ToolError(f'Unbekanntes Werkzeug "{name}". Verfügbar: {", ".join(t.name for t in tools)}')


__all__ = [
    "MEASURES",
    "ToolDef",
    "ToolError",
    "call",
    "create_tools",
]
