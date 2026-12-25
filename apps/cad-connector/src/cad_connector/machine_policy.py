import getpass
import json
import logging
import os
import plistlib
import sys
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path
from typing import Literal

from cad_connector.product import IDENTITY, PRODUCT_NAME

log = logging.getLogger(__name__)

WINDOWS_KEY = rf"SOFTWARE\Policies\{PRODUCT_NAME}\WorkspacePanel"
PACKAGE_ID = ".".join([*reversed(IDENTITY["domain"].split(".")), "workspace-panel"])
MACOS_MACHINE = Path("/Library/Managed Preferences") / f"{PACKAGE_ID}.plist"
UPDATES = ("automatic", "notify", "off")
TELEMETRY = ("on", "errors", "off")
DELAY_DAYS = range(0, 366)

Updates = Literal["automatic", "notify", "off"]
Telemetry = Literal["on", "errors", "off"]


@dataclass(frozen=True)
class MachinePolicy:
    updates: Updates = "automatic"
    update_delay_days: int = 0
    telemetry: Telemetry = "on"

    def holds_back(self, published_at: datetime, now: datetime) -> bool:
        return self.update_delay_days > 0 and now < published_at + timedelta(days=self.update_delay_days)


def policy_from(places: Iterable[Mapping[str, object]]) -> MachinePolicy:
    """Setting by setting, the first place that says it in a valid form decides; the machine's places come first."""
    found = list(places)
    updates = _first(found, "Updates", lambda said: said if said in UPDATES else None)
    delay = _first(found, "UpdateDelayDays", _days)
    telemetry = _first(found, "Telemetry", lambda said: said if said in TELEMETRY else None)
    return MachinePolicy(
        updates=updates if updates is not None else MachinePolicy.updates,
        update_delay_days=delay if delay is not None else MachinePolicy.update_delay_days,
        telemetry=telemetry if telemetry is not None else MachinePolicy.telemetry,
    )


def machine_policy() -> MachinePolicy:
    """What the office's IT set for this computer; the defaults where it set nothing or it cannot be read."""
    try:
        return policy_from(_places())
    except (OSError, ValueError, plistlib.InvalidFileException) as error:
        log.warning("The office's settings for this computer could not be read (%s).", type(error).__name__)
        return MachinePolicy()


def computer_policy() -> MachinePolicy:
    """Only what IT set for the whole computer: what its updater honours, acting for everyone who works on it."""
    try:
        return policy_from(_places()[:1])
    except (OSError, ValueError, plistlib.InvalidFileException) as error:
        log.warning("The office's settings for this computer could not be read (%s).", type(error).__name__)
        return MachinePolicy()


def _first[T](places: list[Mapping[str, object]], name: str, valid: Callable[[object], T | None]) -> T | None:
    for place in places:
        if name in place and (value := valid(place[name])) is not None:
            return value
    return None


def _days(said: object) -> int | None:
    if isinstance(said, bool) or not isinstance(said, int):
        return None
    return min(max(said, DELAY_DAYS.start), DELAY_DAYS.stop - 1)


def _places() -> list[Mapping[str, object]]:
    if written := os.environ.get("CAD_CONNECTOR_POLICY"):
        return [json.loads(Path(written).read_text(encoding="utf-8"))]
    if sys.platform == "win32":
        return _windows_places()
    if sys.platform == "darwin":
        person = MACOS_MACHINE.parent / getpass.getuser() / MACOS_MACHINE.name
        return [_plist(MACOS_MACHINE), _plist(person)]
    return []


def _plist(path: Path) -> Mapping[str, object]:
    if not path.is_file():
        return {}
    with path.open("rb") as file:
        said = plistlib.load(file)
    return said if isinstance(said, dict) else {}


def _windows_places() -> list[Mapping[str, object]]:
    import winreg

    def values(root) -> Mapping[str, object]:
        try:
            with winreg.OpenKey(root, WINDOWS_KEY) as key:
                count = winreg.QueryInfoKey(key)[1]
                return {name: value for name, value, _ in (winreg.EnumValue(key, index) for index in range(count))}
        except FileNotFoundError:
            return {}

    return [values(winreg.HKEY_LOCAL_MACHINE), values(winreg.HKEY_CURRENT_USER)]
