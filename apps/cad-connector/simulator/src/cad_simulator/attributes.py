from uuid import NAMESPACE_URL, uuid5

WALL_LAYER, OPENING_LAYER, SLAB_LAYER, ZONE_LAYER, DRAWING_LAYER, HIDDEN_WORK_LAYER = 1, 2, 3, 4, 5, 7
LAYERS = {
    WALL_LAYER: "Wände",
    OPENING_LAYER: "Öffnungen",
    SLAB_LAYER: "Decken",
    ZONE_LAYER: "Räume",
    DRAWING_LAYER: "Beschriftung",
    HIDDEN_WORK_LAYER: "Abbruch",
}
BRICK, CONCRETE, WOOL, INSULATING_PLASTER, PLASTER = 1, 2, 3, 4, 5
BUILDING_MATERIALS = {
    BRICK: "Hochlochziegel",
    CONCRETE: "Stahlbeton",
    WOOL: "Mineralwolle",
    INSULATING_PLASTER: "Dämmputz",
    PLASTER: "Putz",
}
WHITE_PLASTER, CLEAR_GLASS, BLACK_PAINT = 1, 2, 3
SURFACES = {WHITE_PLASTER: "Putz weiß", CLEAR_GLASS: "Glas", BLACK_PAINT: "Farbe schwarz"}
CORE_MATERIALS = (BRICK, CONCRETE)
COMPOSITES = {
    1: "AW 25 HLZ + 18 WDVS",
    2: "AW 38 HLZ + 14 WDVS",
    3: "IW 12cm HLZ",
    4: "AW 25 Ziegel + 16 Dämmputz",
    5: "AW 25 Ziegel + 20 Mineralwolle",
    6: "AW 38 Ziegel verputzt",
    7: "AW 20 Stahlbeton + 20 Mineralwolle",
    8: "IW 12 Ziegel",
    9: "IW 25 Ziegel Trennwand",
}
COMPOSITE_SKINS = {
    1: ((WOOL, 0.18), (BRICK, 0.25)),
    2: ((WOOL, 0.14), (BRICK, 0.38)),
    3: ((BRICK, 0.12),),
    4: ((INSULATING_PLASTER, 0.16), (BRICK, 0.25)),
    5: ((WOOL, 0.2), (BRICK, 0.25)),
    6: ((PLASTER, 0.02), (BRICK, 0.38)),
    7: ((WOOL, 0.2), (CONCRETE, 0.2)),
    8: ((BRICK, 0.12),),
    9: ((BRICK, 0.25),),
}
COMPOSITE_THICKNESS = {index: round(sum(one for _, one in skins), 6) for index, skins in COMPOSITE_SKINS.items()}
PLINTH = 1
PROFILES = {PLINTH: "Sockelprofil"}
PROFILE_SIZE = {PLINTH: (0.54, 1.2266)}
ZONE_CATEGORIES = {
    1: "Wohnen",
    2: "Nasszelle",
    3: "Verkehrsfläche",
    4: "Sanitär",
    5: "Erschließung",
    6: "Technik",
    7: "Freifläche",
}
ATTRIBUTES = {
    "Layer": LAYERS,
    "Composite": COMPOSITES,
    "Profile": PROFILES,
    "ZoneCategory": ZONE_CATEGORIES,
    "BuildingMaterial": BUILDING_MATERIALS,
    "Surface": SURFACES,
}


def named_guid(name: str) -> str:
    return str(uuid5(NAMESPACE_URL, f"cad-simulator/{name}")).upper()


def attribute_guid(kind: str, index: int) -> str:
    return named_guid(f"{kind}/{index}")


NAME_OF = {attribute_guid(kind, index): name for kind, names in ATTRIBUTES.items() for index, name in names.items()}
INDEX_OF = {kind: {name: index for index, name in names.items()} for kind, names in ATTRIBUTES.items()}
