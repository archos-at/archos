from __future__ import annotations

from pydantic import Field

from agent.common.wire_model import WireModel

FOCUS_ELEMENT_FIELD = "user_message.focus_element"
FOCUS_ELEMENT_ABOUT = (
    "An element of the conversation's model that the person selected: the turn answers about it. A question "
    "with a focus_region is about that region, and its focus_element is ignored. Sent only to a server whose "
    f"hello accepts '{FOCUS_ELEMENT_FIELD}'."
)


class FocusElement(WireModel):
    global_id: str = Field(pattern=r"^[0-9A-Za-z_$]{22}$", description="The element's IFC GlobalId.")
    name: str | None = Field(default=None, max_length=200, description="Its Name, as the model has it.")
    ifc_class: str | None = Field(
        default=None, max_length=64, pattern=r"^Ifc[A-Za-z]+$", description="Its IFC class, as IfcWall."
    )
    storey: str | None = Field(default=None, max_length=200, description="The storey it stands on, by name.")
