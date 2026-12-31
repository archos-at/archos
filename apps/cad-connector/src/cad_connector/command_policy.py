import json
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field, replace
from functools import cache
from hashlib import sha256
from importlib.resources import files  # nosemgrep: python.lang.compatibility.python37.python37-compatibility-importlib2
from typing import Any, Literal

from cad_connector.archicad_port import canonical
from cad_connector.wire import CallFailed, Reach

Access = Literal["read", "screen", "change", "refused"]
Undo = Literal["restores", "fails"]
WHERE = {
    "read": "Read with it instead.",
    "screen": "It changes only what the person sees: run it by itself.",
    "change": "Put it into the steps of a change.",
}


@dataclass(frozen=True)
class OlderTapir:
    """What a command was before a version of Tapir: an installed one stays until the person updates it."""

    missing: bool = False
    since: int | None = None
    lacks: Mapping[str, Sequence[str]] = field(default_factory=dict)
    needs: Mapping[str, Sequence[str]] = field(default_factory=dict)


@dataclass(frozen=True)
class Command:
    name: str
    access: Access
    title: str
    reviewed: str
    official: bool = False
    reason: str | None = None
    since: int = 25
    until: int = 30
    before_tapir: Mapping[str, OlderTapir] = field(default_factory=dict)
    needs_tapir: str | None = None
    rehearsed: bool = True
    makes: str | None = None
    undo: Undo | None = None
    stand_in: str | None = None
    withheld: Mapping[str, Mapping[str, str]] = field(default_factory=dict)
    needs: Mapping[str, Sequence[str]] = field(default_factory=dict)
    presets: Mapping[str, Any] = field(default_factory=dict)
    touches: Mapping[str, Reach] = field(default_factory=dict)

    @property
    def touches_one_thing(self) -> bool:
        return any("." not in one for one in self.touches)

    def runs_in(self, version: int) -> bool:
        return self.needs_tapir is None and self.since <= version <= self.until

    def under(self, tapir: str) -> "Command":
        """The command as an installed Tapir has it."""
        found = self
        for version, was in self.before_tapir.items():
            if _numbers(tapir) >= _numbers(version):
                continue
            reason = f"It needs Tapir {version}; Tapir {tapir} is installed."
            lacking = {kind: dict.fromkeys(names, reason) for kind, names in was.lacks.items()}
            found = replace(
                found,
                needs_tapir=version if was.missing else found.needs_tapir,
                since=was.since or found.since,
                withheld={
                    kind: {**found.withheld.get(kind, {}), **lacking.get(kind, {})}
                    for kind in (*found.withheld, *lacking)
                },
                needs={**found.needs, **was.needs},
            )
        return found


@dataclass(frozen=True)
class Policy:
    server: str
    reasons: Mapping[str, str]
    commands: Mapping[str, Command]
    tapir: str | None = None

    def why_not_offered(self, name: str, version: int) -> str | None:
        command = self.commands[name]
        if command.access == "refused":
            return f"{name} is refused: it {self.reasons[command.reason]}."
        return None if self._offered_in(command, version) else self._wrong_version(command, version)

    def stands_in(self, command: Command, version: int) -> bool:
        """Where Tapir lacks a read, the connector answers it through its stand-in, a command Tapir has there."""
        if command.stand_in is None or command.runs_in(version):
            return False
        return self.commands[command.stand_in].runs_in(version)

    def _offered_in(self, command: Command, version: int) -> bool:
        return command.runs_in(version) or self.stands_in(command, version)

    def allowed(self, name: str, access: tuple[Access, ...], version: int) -> Command:
        command = self.commands.get(name)
        if command is None:
            raise CallFailed("refused", f"{name} is not a reviewed Archicad command.")
        if command.access == "refused":
            raise CallFailed("refused", self.why_not_offered(name, version))
        if command.access not in access:
            raise CallFailed(
                "refused", f"{name} has access {command.access}, which this call does not run. {WHERE[command.access]}"
            )
        if not self._offered_in(command, version):
            raise CallFailed("refused", self._wrong_version(command, version))
        return command

    def _wrong_version(self, command: Command, version: int) -> str:
        if command.needs_tapir is not None:
            return f"{command.name} needs Tapir {command.needs_tapir} or later; Tapir {self.tapir} is installed."
        if version < command.since:
            return f"{command.name} needs Archicad {command.since} or later; this is Archicad {version}."
        return f"{command.name} exists only up to Archicad {command.until}; this is Archicad {version}."


def _numbers(version: str) -> tuple[int, ...]:
    return tuple(int(one) for one in re.findall(r"\d+", version)[:3])


def schema_hash(schema: Mapping) -> str:
    return sha256(canonical(schema).encode()).hexdigest()[:16]


@cache
def command_policy() -> Policy:
    document = json.loads((files("cad_connector") / "command_policy.json").read_text(encoding="utf-8"))
    commands = {name: _command(name, fields) for name, fields in document["commands"].items()}
    return Policy(document["server"], document["reasons"], commands)


def _command(name: str, fields: dict) -> Command:
    before = {version: OlderTapir(**was) for version, was in fields.pop("before_tapir", {}).items()}
    return Command(name, **fields, before_tapir=before)


@cache
def policy_under(tapir: str | None) -> Policy:
    """The policy for the Tapir that is installed in an Archicad."""
    policy = command_policy()
    if tapir is None:
        return policy
    return replace(policy, commands={name: one.under(tapir) for name, one in policy.commands.items()}, tapir=tapir)
