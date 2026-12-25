from dataclasses import dataclass


@dataclass(frozen=True)
class Layer:
    name: str
    thickness: float
    core: bool


@dataclass(frozen=True)
class CompositeBuild:
    name: str
    thickness: float
    layers: tuple[Layer, ...]
    used_with: frozenset[str] = frozenset()

    def drawn(self) -> dict:
        layers = [{"name": one.name, "thickness": one.thickness, "core": one.core} for one in self.layers]
        return {"thickness": self.thickness, "layers": layers}
