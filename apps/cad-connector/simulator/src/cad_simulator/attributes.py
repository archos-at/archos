from uuid import NAMESPACE_URL, uuid5

WALL_LAYER, OPENING_LAYER, SLAB_LAYER, ZONE_LAYER = 1, 2, 3, 4
LAYERS = {WALL_LAYER: "Wände", OPENING_LAYER: "Öffnungen", SLAB_LAYER: "Decken", ZONE_LAYER: "Räume"}
COMPOSITES = (
    "AW 25 Ziegel + 16 Dämmputz",
    "AW 25 Ziegel + 20 Mineralwolle",
    "AW 38 Ziegel verputzt",
    "AW 20 Stahlbeton + 20 Mineralwolle",
    "IW 12 Ziegel",
    "IW 25 Ziegel Trennwand",
)
ZONE_CATEGORIES = ("Wohnen", "Sanitär", "Erschließung", "Technik", "Freifläche")


def named_guid(name: str) -> str:
    return str(uuid5(NAMESPACE_URL, f"cad-simulator/{name}")).upper()


def attribute_guid(kind: str, name: str) -> str:
    return named_guid(f"{kind}/{name}")


NAMES = {"Composite": COMPOSITES, "ZoneCategory": ZONE_CATEGORIES, "Layer": tuple(LAYERS.values())}
NAME_OF = {attribute_guid(kind, name): name for kind, names in NAMES.items() for name in names}


def attributes_by_type(archicad: object, given: dict) -> dict:
    kind = given["attributeType"]
    return {
        "attributes": [
            {
                "attributeId": {"guid": attribute_guid(kind, name)},
                "index": index,
                "name": name,
                "folderPath": [],
                "modificationTime": 1700000000,
            }
            for index, name in enumerate(NAMES.get(kind, ()), start=1)
        ]
    }
