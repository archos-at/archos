from collections import OrderedDict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from hashlib import sha256
from typing import Any

from cad_connector.archicad_port import canonical
from cad_connector.step_schema import holds_reference

KEPT_PREVIEWS = 64
TOUCHES = "touches"


def digest(document: Any) -> str:
    return sha256(canonical(document).encode()).hexdigest()


@dataclass(frozen=True)
class SeenPreview:
    """What a preview read of each element, and what it would do, to compare with when it is applied."""

    project_key: str
    commands: Sequence[dict]
    states: Mapping[str, str]
    labels: Mapping[str, str]
    seconds: float = 0.0
    revision: int = 0
    zones: Mapping[str, dict] | None = None
    tried: Any = None

    @property
    def basis(self) -> str:
        return digest([self.project_key, self.commands, self.states])

    def moved(self, states: Mapping[str, str]) -> list[str]:
        """The elements that are no longer as this preview saw them, by their names."""
        return [
            self.labels.get(guid, f"element {guid}")
            for guid, state in states.items()
            if self.states.get(guid, state) != state
        ]

    def covers(self, other: "SeenPreview") -> bool:
        """Whether the other would do nothing this one did not show: the same, or fewer elements."""
        if self.project_key != other.project_key or not other.states.keys() <= self.states.keys():
            return False
        if list(self.commands) == list(other.commands):
            return True
        if holds_reference(list(self.commands)):
            return False
        shown = {part for command in self.commands for part in _parts(command)}
        return all(part in shown for command in other.commands for part in _parts(command))


def _parts(command: dict) -> list[str]:
    name, parameters = command["command"], command["parameters"]
    lists = {key: value for key, value in parameters.items() if isinstance(value, list)}
    rest = {key: value for key, value in parameters.items() if key not in lists}
    reached = [canonical([name, one]) for one in command.get(TOUCHES, ())]
    items = [canonical([name, rest, key, one]) for key, found in lists.items() for one in found]
    return [*(items or [canonical([name, rest])]), *reached]


@dataclass
class SeenPreviews:
    by_basis: OrderedDict[str, SeenPreview] = field(default_factory=OrderedDict)

    def keep(self, preview: SeenPreview) -> str:
        basis = preview.basis
        self.by_basis[basis] = preview
        self.by_basis.move_to_end(basis)
        while len(self.by_basis) > KEPT_PREVIEWS:
            self.by_basis.popitem(last=False)
        return basis

    def get(self, basis: str) -> SeenPreview | None:
        return self.by_basis.get(basis)
