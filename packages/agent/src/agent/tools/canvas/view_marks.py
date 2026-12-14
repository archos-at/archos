from __future__ import annotations

import re
from typing import TYPE_CHECKING
from typing import Any

from .calls import Refused

if TYPE_CHECKING:
    from .marks import AnnotationProposal

IFC_GLOBAL_ID = re.compile(r"^[0-9A-Za-z_$]{22}$")
MAX_MARKED_ELEMENTS = 500


def _words(value: object) -> str:
    return " ".join(str(value).split()) if value is not None else ""


def _elements(proposal: AnnotationProposal, index: int) -> list[str]:
    elements = list(dict.fromkeys(_words(element) for element in proposal.elements if _words(element)))
    if len(elements) > MAX_MARKED_ELEMENTS:
        raise Refused(f"Error: Proposal {index}: at most {MAX_MARKED_ELEMENTS} `elements`.")
    invented = [element for element in elements if not IFC_GLOBAL_ID.match(element)]
    if invented:
        raise Refused(
            f"Error: Proposal {index}: {', '.join(invented[:3])} is no IFC GlobalId. "
            "Take the 22-character GlobalIds from the model."
        )
    return elements


def view_payload(proposal: AnnotationProposal, index: int, *, max_body: int, max_basis: int) -> dict[str, Any] | None:
    """A mark on a building model's elements: the view names them and the server frames them; None for a page."""
    elements = _elements(proposal, index)
    if not elements:
        return None
    if proposal.finding or proposal.link:
        raise Refused(f"Error: Proposal {index}: a `finding` sits on a page, not on a model's elements.")
    body = _words(proposal.body)
    if not body or len(body) > max_body:
        raise Refused(f"Error: Proposal {index}: `body` must have 1 to {max_body} characters.")
    payload: dict[str, Any] = {
        "page": 1,
        "shape": "point",
        "x": 0.5,
        "y": 0.5,
        "kind": proposal.kind,
        "body": body,
        "viewpoint": {
            "components": {"selection": elements, "defaultVisibility": True, "exceptions": [], "coloring": []},
        },
    }
    if basis := _words(proposal.basis):
        payload["basis"] = basis[:max_basis]
    return payload
