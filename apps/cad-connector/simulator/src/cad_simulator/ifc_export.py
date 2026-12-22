import math
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from uuid import UUID

from cad_simulator.building import IFC_ALPHABET, PROPERTY, STORIES, Element
from cad_simulator.properties import named_guid

HEADER = """ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');
FILE_NAME('{name}','2026-01-01T00:00:00',('cad-simulator'),('cad-simulator'),'cad-simulator','cad-simulator','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
"""
FOOTER = "ENDSEC;\nEND-ISO-10303-21;\n"
CLASSES = {"Wall": "IFCWALL", "Door": "IFCDOOR", "Window": "IFCWINDOW", "Slab": "IFCSLAB", "Zone": "IFCSPACE"}
TAILS = {"Wall": ",.STANDARD.", "Slab": ",.FLOOR."}
FIRE_RATING = PROPERTY["Brandschutz/Feuerwiderstand"]


def _global_id(name: str) -> str:
    number = UUID(named_guid(f"ifc/{name}")).int
    return "".join(IFC_ALPHABET[(number >> shift) & 63] for shift in range(126, -1, -6))


def _text(value: str) -> str:
    escaped = value.replace("\\", "\\\\").replace("'", "''")
    return "'" + "".join(one if ord(one) < 128 else f"\\X2\\{ord(one):04X}\\X0\\" for one in escaped) + "'"


def _refs(ids: Iterable[str]) -> str:
    return "(" + ",".join(ids) + ")"


@dataclass
class IfcFile:
    lines: list[str] = field(default_factory=list)

    def add(self, entity: str) -> str:
        reference = f"#{len(self.lines) + 1}"
        self.lines.append(f"{reference}={entity};")
        return reference

    def point(self, *coordinates: float) -> str:
        return self.add(f"IFCCARTESIANPOINT(({','.join(f'{one:.6f}' for one in coordinates)}))")

    def direction(self, *ratios: float) -> str:
        return self.add(f"IFCDIRECTION(({','.join(f'{one:.6f}' for one in ratios)}))")

    def placement(self, parent: str, origin: tuple[float, float, float], turn: float = 0.0) -> str:
        up, along = self.direction(0, 0, 1), self.direction(math.cos(turn), math.sin(turn), 0)
        axes = self.add(f"IFCAXIS2PLACEMENT3D({self.point(*origin)},{up},{along})")
        return self.add(f"IFCLOCALPLACEMENT({parent},{axes})")


@dataclass
class BuildingExport:
    file: IfcFile = field(default_factory=IfcFile)
    context: str = ""
    walls: dict[str, tuple[str, str]] = field(default_factory=dict)

    def write(self, file_name: str, elements: Mapping[str, Element]) -> str:
        file = self.file
        origin = file.add(f"IFCAXIS2PLACEMENT3D({file.point(0, 0, 0)},$,$)")
        self.context = file.add(f"IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,{origin},$)")
        units = [
            file.add(f"IFCSIUNIT(*,.{kind}.,$,.{name}.)")
            for kind, name in (
                ("LENGTHUNIT", "METRE"),
                ("AREAUNIT", "SQUARE_METRE"),
                ("VOLUMEUNIT", "CUBIC_METRE"),
                ("PLANEANGLEUNIT", "RADIAN"),
            )
        ]
        assignment = file.add(f"IFCUNITASSIGNMENT({_refs(units)})")
        project = file.add(
            f"IFCPROJECT('{_global_id('project')}',$,'Wohnhaus Lindengasse',$,$,$,$,({self.context}),{assignment})"
        )
        ground = file.placement("$", (0.0, 0.0, 0.0))
        site = file.add(f"IFCSITE('{_global_id('site')}',$,'Lindengasse 12',$,$,{ground},$,$,.ELEMENT.,$,$,$,$,$)")
        house = file.placement(ground, (0.0, 0.0, 0.0))
        building = file.add(f"IFCBUILDING('{_global_id('building')}',$,'Wohnhaus',$,$,{house},$,$,.ELEMENT.,$,$,$)")
        self._aggregate("site", project, [site])
        self._aggregate("building", site, [building])
        self._aggregate("storeys", building, [self._storey(story, house, elements) for story in STORIES])
        return HEADER.format(name=file_name.replace("'", "")) + "\n".join(file.lines) + "\n" + FOOTER

    def _aggregate(self, name: str, whole: str, parts: list[str]) -> None:
        self.file.add(f"IFCRELAGGREGATES('{_global_id(f'aggregate/{name}')}',$,$,$,{whole},{_refs(parts)})")

    def _storey(self, story, house: str, elements: Mapping[str, Element]) -> str:
        place = self.file.placement(house, (0.0, 0.0, story.level))
        storey = self.file.add(
            f"IFCBUILDINGSTOREY('{_global_id(f'storey/{story.index}')}',$,{_text(story.name)},$,$,{place},$,$,"
            f".ELEMENT.,{story.level:.6f})"
        )
        own = sorted((one for one in elements.values() if one.story == story.index), key=lambda one: one.kind != "Wall")
        products = [(one, self._product(one, place, story.level)) for one in own]
        contained = [reference for one, reference in products if one.kind != "Zone"]
        rooms = [reference for one, reference in products if one.kind == "Zone"]
        if contained:
            relation = _global_id(f"contained/{story.index}")
            self.file.add(f"IFCRELCONTAINEDINSPATIALSTRUCTURE('{relation}',$,$,$,{_refs(contained)},{storey})")
        if rooms:
            self._aggregate(f"rooms/{story.index}", storey, rooms)
        return storey

    def _product(self, element: Element, storey: str, level: float) -> str:
        place, shape = self._geometry(element, storey, level)
        name = element.details["name"] if element.kind == "Zone" else element.element_id
        head = f"{CLASSES[element.kind]}('{element.ifc_global_id}',$,{_text(name)},$,$,{place},{shape}"
        product = self.file.add(f"{head},{self._tail(element)})")
        if element.kind == "Wall":
            self.walls[element.guid] = (product, place)
        if element.kind in ("Door", "Window"):
            self._cut(element, product, place)
        self._fire_rating(element, product)
        return product

    def _tail(self, element: Element) -> str:
        if element.kind == "Zone":
            return f"{_text(element.details['name'])},.ELEMENT.,.INTERNAL.,$"
        tag = _text(element.guid)
        if element.kind in ("Door", "Window"):
            return f"{tag},{element.details['height']:.6f},{element.details['width']:.6f},$,$,$"
        return tag + TAILS[element.kind]

    def _geometry(self, element: Element, storey: str, level: float) -> tuple[str, str]:
        details = element.details
        if element.kind == "Wall":
            begin, end = details["begCoordinate"], details["endCoordinate"]
            turn = math.atan2(end["y"] - begin["y"], end["x"] - begin["x"])
            place = self.file.placement(storey, (begin["x"], begin["y"], details["zCoordinate"] - level), turn)
            half = element.thickness / 2
            return place, self._prism(self._corners(0.0, element.length, half), details["height"])
        if element.kind in ("Door", "Window"):
            wall_place = self.walls[details["ownerElementId"]["guid"]][1]
            place = self.file.placement(wall_place, (details["centerOffset"], 0.0, details["sillHeight"]))
            half = details["width"] / 2
            return place, self._prism(self._corners(-half, half, 0.03), details["height"])
        outline = [(one["x"], one["y"]) for one in details["polygonOutline"]]
        depth = details["height"] if element.kind == "Zone" else details["thickness"]
        bottom = 0.0 if element.kind == "Zone" else -depth
        return self.file.placement(storey, (0.0, 0.0, bottom)), self._prism(outline, depth)

    def _corners(self, begin: float, end: float, half: float) -> list[tuple[float, float]]:
        return [(begin, -half), (end, -half), (end, half), (begin, half)]

    def _prism(self, corners: list[tuple[float, float]], depth: float) -> str:
        points = [self.file.point(*corner) for corner in corners]
        outline = self.file.add(f"IFCPOLYLINE({_refs([*points, points[0]])})")
        profile = self.file.add(f"IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,{outline})")
        axes = self.file.add(f"IFCAXIS2PLACEMENT3D({self.file.point(0, 0, 0)},$,$)")
        solid = self.file.add(f"IFCEXTRUDEDAREASOLID({profile},{axes},{self.file.direction(0, 0, 1)},{depth:.6f})")
        body = self.file.add(f"IFCSHAPEREPRESENTATION({self.context},'Body','SweptSolid',({solid}))")
        return self.file.add(f"IFCPRODUCTDEFINITIONSHAPE($,$,({body}))")

    def _cut(self, element: Element, product: str, place: str) -> None:
        wall = self.walls[element.details["ownerElementId"]["guid"]][0]
        half = element.details["width"] / 2
        shape = self._prism(self._corners(-half, half, 0.5), element.details["height"])
        opening = self.file.add(
            f"IFCOPENINGELEMENT('{_global_id(f'opening/{element.guid}')}',$,$,$,$,{place},{shape},$,.OPENING.)"
        )
        self.file.add(f"IFCRELVOIDSELEMENT('{_global_id(f'voids/{element.guid}')}',$,$,$,{wall},{opening})")
        self.file.add(f"IFCRELFILLSELEMENT('{_global_id(f'fills/{element.guid}')}',$,$,$,{opening},{product})")

    def _fire_rating(self, element: Element, product: str) -> None:
        rating = element.values.get(FIRE_RATING)
        if not isinstance(rating, str):
            return
        value = self.file.add(f"IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL({_text(rating)}),$)")
        name = f"Pset_{element.kind}Common"
        properties = self.file.add(f"IFCPROPERTYSET('{_global_id(f'pset/{element.guid}')}',$,'{name}',$,({value}))")
        relation = _global_id(f"defines/{element.guid}")
        self.file.add(f"IFCRELDEFINESBYPROPERTIES('{relation}',$,$,$,({product}),{properties})")


def building_ifc(file_name: str, elements: Mapping[str, Element]) -> str:
    return BuildingExport().write(file_name, elements)
