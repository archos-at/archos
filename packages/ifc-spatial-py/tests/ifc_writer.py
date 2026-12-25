from __future__ import annotations

from pathlib import Path
from typing import Any

import ifcopenshell
from ifc_spatial.model import SpatialModel


def gid(tag: str) -> str:
    return f"1Brand{tag}".ljust(22, "0")[:22]


class Writer:
    def __init__(self, name: str) -> None:
        self.file = ifcopenshell.file(schema="IFC4")
        f = self.file
        self.z = f.create_entity("IfcDirection", DirectionRatios=(0.0, 0.0, 1.0))
        self.x = f.create_entity("IfcDirection", DirectionRatios=(1.0, 0.0, 0.0))
        axes = f.create_entity(
            "IfcAxis2Placement3D",
            Location=f.create_entity("IfcCartesianPoint", Coordinates=(0.0, 0.0, 0.0)),
            Axis=self.z,
            RefDirection=self.x,
        )
        self.context = f.create_entity(
            "IfcGeometricRepresentationContext",
            ContextType="Model",
            CoordinateSpaceDimension=3,
            Precision=1e-5,
            WorldCoordinateSystem=axes,
        )
        self.placement = f.create_entity("IfcLocalPlacement", RelativePlacement=axes)
        units = f.create_entity(
            "IfcUnitAssignment",
            Units=[
                f.create_entity("IfcSIUnit", UnitType="LENGTHUNIT", Name="METRE"),
                f.create_entity("IfcSIUnit", UnitType="AREAUNIT", Name="SQUARE_METRE"),
                f.create_entity("IfcSIUnit", UnitType="VOLUMEUNIT", Name="CUBIC_METRE"),
            ],
        )
        self.project = f.create_entity(
            "IfcProject",
            GlobalId=gid("Project"),
            Name=name,
            RepresentationContexts=[self.context],
            UnitsInContext=units,
        )

    def box(self, name: str, coords: tuple[float, float, float, float, float, float]) -> Any:
        x0, x1, y0, y1, z0, z1 = coords
        f = self.file
        profile = f.create_entity(
            "IfcRectangleProfileDef",
            ProfileType="AREA",
            ProfileName=name,
            Position=f.create_entity(
                "IfcAxis2Placement2D",
                Location=f.create_entity("IfcCartesianPoint", Coordinates=((x0 + x1) / 2, (y0 + y1) / 2)),
            ),
            XDim=x1 - x0,
            YDim=y1 - y0,
        )
        solid = f.create_entity(
            "IfcExtrudedAreaSolid",
            SweptArea=profile,
            Position=f.create_entity(
                "IfcAxis2Placement3D",
                Location=f.create_entity("IfcCartesianPoint", Coordinates=(0.0, 0.0, z0)),
                Axis=self.z,
                RefDirection=self.x,
            ),
            ExtrudedDirection=self.z,
            Depth=z1 - z0,
        )
        return f.create_entity(
            "IfcProductDefinitionShape",
            Representations=[
                f.create_entity(
                    "IfcShapeRepresentation",
                    ContextOfItems=self.context,
                    RepresentationIdentifier="Body",
                    RepresentationType="SweptSolid",
                    Items=[solid],
                )
            ],
        )

    def product(self, cls: str, tag: str, name: str, coords: Any = None, **extra: Any) -> Any:
        return self.file.create_entity(
            cls,
            GlobalId=gid(tag),
            Name=name,
            ObjectPlacement=self.placement,
            Representation=None if coords is None else self.box(name, coords),
            **extra,
        )

    def polyline(self, corners: list[tuple[float, float]]) -> Any:
        points = [self.file.create_entity("IfcCartesianPoint", Coordinates=c) for c in corners]
        return self.file.create_entity("IfcPolyline", Points=points)

    def curve(self, corners: list[tuple[float, float]], identifier: str) -> Any:
        return self.curves([self.polyline(corners)], identifier)

    def curves(self, items: list[Any], identifier: str) -> Any:
        return self.file.create_entity(
            "IfcProductDefinitionShape",
            Representations=[
                self.file.create_entity(
                    "IfcShapeRepresentation",
                    ContextOfItems=self.context,
                    RepresentationIdentifier=identifier,
                    RepresentationType="Curve2D",
                    Items=items,
                )
            ],
        )

    def pset(self, tag: str, name: str, properties: list[tuple[str, str, Any]], elements: list[Any]) -> None:
        f = self.file
        values = [
            f.create_entity("IfcPropertySingleValue", Name=key, NominalValue=f.create_entity(kind, value))
            for key, kind, value in properties
        ]
        f.create_entity(
            "IfcRelDefinesByProperties",
            GlobalId=gid(f"Def{tag}"),
            RelatedObjects=elements,
            RelatingPropertyDefinition=f.create_entity(
                "IfcPropertySet", GlobalId=gid(f"Pset{tag}"), Name=name, HasProperties=values
            ),
        )

    def rel(self, cls: str, tag: str, **kwargs: Any) -> Any:
        return self.file.create_entity(cls, GlobalId=gid(tag), **kwargs)

    def write(self, path: Path) -> SpatialModel:
        self.file.write(str(path))
        return SpatialModel(str(path))
