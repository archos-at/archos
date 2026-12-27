import re
from collections import Counter
from collections.abc import Iterable, Sequence

from cad_connector.property_catalogue import Property, PropertyCatalogue
from cad_connector.wire import ElementRow

COMPOSITE, THICKNESS = "Construction_CompositeName", "General_Thickness"
MILLIMETRES = 3


def kinship(catalogue: PropertyCatalogue) -> list[Property]:
    return [prop for key in (COMPOSITE, THICKNESS) if (prop := catalogue.get(key)) is not None]


def id_prefix(element_id: str | None) -> str | None:
    return re.split(r"\d", element_id or "", maxsplit=1)[0].strip(" _-.") or None


def groups_of(rows: Iterable[ElementRow]) -> list[dict]:
    """What the elements are now, so that the ones unlike the others stand out before they are changed."""
    counted = Counter(_likeness(one) for one in rows)
    names = ("type", "idPrefix", "composite", "thickness")
    return [{**dict(zip(names, likeness, strict=True)), "count": count} for likeness, count in counted.most_common()]


def _likeness(row: ElementRow) -> tuple:
    thickness = row.values.get(THICKNESS)
    measured = round(thickness, MILLIMETRES) if isinstance(thickness, int | float) else None
    return row.type, id_prefix(row.element_id), row.values.get(COMPOSITE) or None, measured


def only(rows: Sequence[ElementRow], columns: Sequence[Property]) -> list[ElementRow]:
    keys = [one.key for one in columns]
    return [row.model_copy(update={"values": {key: row.values.get(key) for key in keys}}) for row in rows]
