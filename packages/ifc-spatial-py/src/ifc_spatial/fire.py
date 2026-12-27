from __future__ import annotations

from ifc_spatial.fire_compartments import compartment_area  # noqa: F401
from ifc_spatial.fire_constants import SEPARATION_SLACK  # noqa: F401
from ifc_spatial.fire_distance import distance_to_site_boundary  # noqa: F401
from ifc_spatial.fire_escape import escape_level  # noqa: F401
from ifc_spatial.fire_separation import _declares_fire_rating  # noqa: F401
from ifc_spatial.fire_separation import separating_elements  # noqa: F401

__all__ = [
    "SEPARATION_SLACK",
    "compartment_area",
    "distance_to_site_boundary",
    "escape_level",
    "separating_elements",
]
