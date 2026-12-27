from typing import Literal

from pydantic import AliasChoices
from pydantic import ConfigDict
from pydantic import Field
from pydantic import model_validator

from agent.cards.card_model import CardModel


class IfcPropertyMatch(CardModel):
    model_config = ConfigDict(
        json_schema_extra={"description": "One property predicate, in the filter grammar of bim-model-query."}
    )

    name: str = Field(min_length=1, description="Property name, e.g. 'IsExternal' or 'FireRating'")
    set: str | None = Field(
        default=None,
        description="Property-set name, e.g. 'Pset_WallCommon'. Omit to search every set.",
    )
    operator: Literal["eq", "neq", "contains", "gt", "gte", "lt", "lte", "exists", "missing"] = Field(
        default="eq", description="Comparison. 'exists'/'missing' take no value."
    )
    value: str | float | bool | None = Field(default=None, description="Value to compare against")
    source: Literal["property", "quantity"] = Field(
        default="property", description="Which store to search: 'property' (default) or 'quantity'"
    )


class IfcElementMatch(CardModel):
    model_config = ConfigDict(
        populate_by_name=True,
        json_schema_extra={
            "description": (
                "The SET of elements to highlight, as a filter rather than a list of ids.\n"
                "\n"
                "Exactly the ``filter`` object in the ``body`` of ``bim-model-query`` — the browser re-runs\n"
                "it against the model, so the highlight covers every matching element and\n"
                "nothing has to survive the model's context window.\n"
                "\n"
                "``bim-model-query`` spells its filter keys in camelCase (``ifcTypes``,\n"
                "``nameContains``) and this card is authored in snake_case like every other\n"
                "card field. The agent is told to reuse the filter it already wrote, so BOTH\n"
                "spellings are accepted and normalise to the snake_case field: without the\n"
                "aliases a copied filter validated cleanly with every key silently dropped,\n"
                "leaving an empty match, and a highlight group that selects nothing."
            )
        },
    )

    ifc_types: list[str] | None = Field(
        default=None,
        validation_alias=AliasChoices("ifc_types", "ifcTypes"),
        description="Canonical IFC types, e.g. ['IfcWall']",
    )
    storeys: list[str] | None = Field(default=None, description="Storey names, e.g. ['Erdgeschoss']")
    name_contains: str | None = Field(
        default=None,
        validation_alias=AliasChoices("name_contains", "nameContains"),
        description="Case-insensitive substring of the element name",
    )
    material: str | None = Field(default=None, description="Case-insensitive substring of a material name")
    classification: str | None = Field(
        default=None, description="Case-insensitive substring of a classification code or label"
    )
    properties: list[IfcPropertyMatch] | None = Field(default=None, description="Property predicates, all required")

    def is_empty(self) -> bool:
        return not any(
            (self.ifc_types, self.storeys, self.name_contains, self.material, self.classification, self.properties)
        )


class IfcHighlight(CardModel):
    model_config = ConfigDict(
        json_schema_extra={
            "description": (
                "One set of model elements to call out, with a verdict.\n"
                "\n"
                "EXACTLY ONE of ``match`` or ``global_ids`` — never both, never neither.\n"
                "A highlight with both is dropped, taking its whole card with it.\n"
                "\n"
                "Prefer ``match`` whenever the answer is about a set rather than about\n"
                "elements you named: the filter is re-run in the browser, so the whole set\n"
                "lights up."
            )
        }
    )

    global_ids: list[str] | None = Field(
        default=None,
        min_length=1,
        description=(
            "IFC GlobalIds returned by bim-model-query or by ifc_measure. Never invent these: an id you did "
            "not see is a wrong answer. Use for a handful of elements the answer names; use 'match' for "
            "a set. When the answer came from a measurement, the ids to highlight are the ones the "
            "measurement itself names: every ifc_measure answer ends with a 'Bezug:' line listing exactly "
            "the elements the number was derived from, and highlighting those shows the user the thing "
            "that was measured rather than a description of it."
        ),
    )
    match: IfcElementMatch | None = Field(
        default=None,
        description=(
            "The bim-model-query filter that selects this set. Preferred over global_ids for anything "
            "larger than a few elements — reuse the exact filters you queried with."
        ),
    )
    label: str = Field(min_length=1, description="What is being shown, e.g. 'Fluchtweg > 40 m'")
    status: Literal["pass", "fail", "warning", "info"] = Field(
        default="info", description="Verdict colour: pass=green, fail=red, warning=amber, info=neutral"
    )
    rule_id: str | None = Field(
        default=None,
        description=(
            "The ruleId of the model reading this verdict is about, exactly as bim-model-query reported it. "
            "Each element then carries the value the model has for it. Leave empty when no reading was judged."
        ),
    )
    value: str | None = Field(
        default=None,
        description=(
            "The value the verdict is about, with its unit, as the answer states it, e.g. '0,785 m'. Give it for "
            "a value that is not a model reading, such as one ifc_measure returned; it is shown on every element "
            "here, so elements with different values are separate highlights. Leave empty when rule_id says it."
        ),
    )

    @model_validator(mode="after")
    def exactly_one_selector(self) -> IfcHighlight:
        if (self.global_ids is None) == (self.match is None):
            raise ValueError("give exactly one of 'global_ids' or 'match'")
        if self.match is not None and self.match.is_empty():
            raise ValueError("'match' needs at least one criterion — an empty filter selects the whole building")
        return self


class IfcViewerCard(CardModel):
    model_config = ConfigDict(
        json_schema_extra={
            "description": (
                "The project's IFC model in 3D: one card marks every element the answer judges, across all topics.\n"
                "\n"
                "Use when the answer is ABOUT specific parts of the building and seeing them\n"
                "beats reading their names — a compliance finding on particular walls, the\n"
                "rooms that fall below a required area, the escape route being discussed.\n"
                'Do NOT use it as a decorative "here is your building": an unhighlighted\n'
                "viewer says nothing a sentence does not."
            )
        }
    )

    type: Literal["ifc_viewer"]
    title: str = Field(min_length=1, description="Short heading, e.g. 'Brandabschnitte – EG'")
    model_file: str | None = Field(
        default=None,
        description=(
            "File name of the model, exactly as bim-model-query reported it (e.g. 'haus-a.ifc'). "
            "Leave empty when the project has only one model."
        ),
    )
    highlights: list[IfcHighlight] | None = Field(
        default=None, description="Element groups to colour in the viewer, each with a verdict"
    )
    storey: str | None = Field(default=None, description="Storey name to isolate on open, e.g. 'Erdgeschoss'")
    note: str | None = Field(default=None, description="Optional one-line clarification under the viewer")


class IfcScheduleCard(CardModel):
    model_config = ConfigDict(
        json_schema_extra={
            "description": (
                "The project's Raumbuch (room schedule) straight from the model.\n"
                "\n"
                "The card names WHICH table to show; the frontend fetches the numbers from\n"
                "the model itself. The model therefore cannot get an area wrong, because it\n"
                "never supplies one — the same reason the viewer card carries GlobalIds and\n"
                "not geometry.\n"
                "\n"
                'Use when the user asks for room areas, a Flächenaufstellung, or "what rooms\n'
                'are on the second floor".'
            )
        }
    )

    type: Literal["ifc_schedule"]
    title: str = Field(min_length=1, description="Short heading, e.g. 'Flächenaufstellung'")
    model_file: str | None = Field(
        default=None,
        description="File name of the model as bim-model-query reported it. Empty when the project has one model.",
    )
    storey: str | None = Field(
        default=None, description="Limit the table to one storey, e.g. 'Erdgeschoss'. Empty shows all."
    )
    note: str | None = Field(default=None, description="Optional one-line clarification")


class IfcComplianceCard(CardModel):
    model_config = ConfigDict(
        json_schema_extra={
            "description": (
                "The Prüfbuch: the values the model publishes for a building-law check.\n"
                "\n"
                "Carries only WHICH subjects to show; the frontend reads the values and what\n"
                "is missing from the model itself. It shows no limit and no verdict: state\n"
                "those in the text, each with the passage it rests on.\n"
                "\n"
                "Use beside an answer that judges the model, or when the user asks what they\n"
                "have to add to it. The card stays correct after the model changes, and a\n"
                "sentence does not.\n"
                "\n"
                "NEVER present this as proof of compliance (a Nachweis). It reads only published\n"
                "property values and no geometry, and escape-route lengths, guardrail\n"
                "heights and fire-compartment sizes are not in it at all."
            )
        }
    )

    type: Literal["ifc_compliance"]
    title: str = Field(min_length=1, description="Short heading, e.g. 'Anforderungen Brandschutz'")
    model_file: str | None = Field(
        default=None,
        description="File name of the model as bim-model-query reported it. Empty when the project has one model.",
    )
    rule_ids: list[str] = Field(
        default_factory=list,
        max_length=20,
        description=(
            "Subject ids from bim-model-query op='compliance' (e.g. 'oib2-fire-resistance-load-bearing') "
            "to narrow the card to what this answer is about. Empty shows all. "
            "Use ONLY ids the tool reported; the card says so when one does not resolve."
        ),
    )
    note: str | None = Field(default=None, description="Optional one-line clarification")


class IfcElementCard(CardModel):
    model_config = ConfigDict(
        json_schema_extra={
            "description": (
                "One element of the model, in full, with a link into the 3D view.\n"
                "\n"
                "Use when the answer is ABOUT a specific element the user will want to look\n"
                "at — the wall that fails a requirement, the door being discussed. The card\n"
                "carries only the GlobalId; every property shown is read live from the model."
            )
        }
    )

    type: Literal["ifc_element"]
    title: str = Field(min_length=1, description="Short heading, e.g. 'Aussenwand Nord'")
    global_id: str = Field(
        min_length=1,
        description=("IFC GlobalId returned by bim-model-query. Never invent one: an unseen id resolves to nothing."),
    )
    model_file: str | None = Field(default=None, description="Model file name; empty when there is one model.")
    note: str | None = Field(default=None, description="Why this element matters to the answer")


class IfcDiffCard(CardModel):
    model_config = ConfigDict(
        json_schema_extra={
            "description": (
                "What changed between two revisions of the model.\n"
                "\n"
                "Names the two files; the frontend computes the comparison by IFC GlobalId.\n"
                'Use for "what changed since the last submission" — the question a pair of\n'
                "plan PDFs cannot answer."
            )
        }
    )

    type: Literal["ifc_diff"]
    title: str = Field(min_length=1, description="Short heading, e.g. 'Änderungen seit Einreichung'")
    base_model_file: str = Field(min_length=1, description="The older revision's file name")
    model_file: str | None = Field(
        default=None, description="The newer revision's file name. Empty uses the project's current model."
    )
    note: str | None = Field(default=None, description="Optional one-line clarification")


class IfcModelPickerCard(CardModel):
    model_config = ConfigDict(
        json_schema_extra={
            "description": (
                "A clickable list of the project's IFC models — pick one to open in the viewer.\n"
                "\n"
                'Emit for "zeig mir das Modell" / "welches Modell" when the user wants to SEE\n'
                "or OPEN the building and the project may hold several models. Each model is\n"
                "a tile that opens the BIM viewer on click.\n"
                "\n"
                "It carries only WHICH view to offer — never a list of file names: the\n"
                "renderer reads the project's models itself."
            )
        }
    )

    type: Literal["ifc_model_picker"]
    title: str = Field(min_length=1, description="Short heading, e.g. 'Welches Modell möchten Sie öffnen?'")
    note: str | None = Field(default=None, description="Optional one-line clarification under the tiles")
