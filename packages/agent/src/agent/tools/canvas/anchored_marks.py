from __future__ import annotations

import re
from typing import TYPE_CHECKING
from typing import Any

from .calls import Refused

if TYPE_CHECKING:
    from .marks import AnnotationProposal

IFC_GLOBAL_ID = re.compile(r"^[0-9A-Za-z_$]{22}$")
MAX_MARKED_ELEMENTS = 500
MAX_PASSAGE = 2000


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


def _anchor(proposal: AnnotationProposal, index: int) -> dict[str, Any] | None:
    elements = _elements(proposal, index)
    passage = _words(proposal.passage)
    if elements and passage:
        raise Refused(f"Error: Proposal {index}: a mark sits on `elements` of a model or on a `passage`, not on both.")
    if elements:
        return {
            "viewpoint": {
                "components": {"selection": elements, "defaultVisibility": True, "exceptions": [], "coloring": []}
            }
        }
    if len(passage) > MAX_PASSAGE:
        raise Refused(f"Error: Proposal {index}: quote at most {MAX_PASSAGE} characters as the `passage`.")
    return {"passage": {"exact": passage}} if passage else None


def anchored_payload(
    proposal: AnnotationProposal, index: int, *, max_body: int, max_basis: int
) -> dict[str, Any] | None:
    """A mark no page holds: on a model's elements (the server frames them) or a text's words; None for a page."""
    anchor = _anchor(proposal, index)
    if anchor is None:
        return None
    if proposal.finding or proposal.link:
        raise Refused(
            f"Error: Proposal {index}: a `finding` sits on a page, not on a model's elements or a text's words."
        )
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
        **anchor,
    }
    if basis := _words(proposal.basis):
        payload["basis"] = basis[:max_basis]
    return payload
