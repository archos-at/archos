from dataclasses import dataclass

from cad_simulator.properties import named_guid


@dataclass(frozen=True)
class Layout:
    folder: str
    number: str
    name: str
    numbered_by_hand: bool = False
    reserved_by_another: bool = False

    @property
    def key(self) -> str:
        return f"{self.folder}/{self.number}"


LAYOUTS = (
    Layout("Einreichplan", "A.01", "E-01 Grundriss EG"),
    Layout("Einreichplan", "A.02", "E-02 Grundriss OG"),
    Layout("Einreichplan", "A.03", "E-03 Schnitte"),
    Layout("Einreichplan", "A.04", "Ansichten neu"),
    Layout("Ausführungsplan", "P-1", "Grundriss EG", numbered_by_hand=True),
)


def layout_book() -> dict[str, Layout]:
    return {named_guid(f"layout/{one.key}"): one for one in LAYOUTS}
