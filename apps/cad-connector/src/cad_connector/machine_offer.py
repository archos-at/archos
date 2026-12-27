import contextlib
import getpass
import json
import logging
import os
import subprocess
import sys
import time
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path

from cad_connector.machine_files import write_whole
from cad_connector.machine_outcomes import FILE as OUTCOMES_FILE, InstallerOutcome, read_outcomes
from cad_connector.machine_policy import MachinePolicy, machine_policy
from cad_connector.product import PRODUCT_NAME

log = logging.getLogger(__name__)

MACOS_ROOT = Path("/Library/Application Support/WorkspacePanel")
UPDATER_TASK = f"{PRODUCT_NAME} in Archicad updater"
TEST_PLACE = "CAD_CONNECTOR_MACHINE"
REFRESH_SECONDS = 24 * 3600
WAKE_SECONDS = 30


@dataclass(frozen=True)
class MachinePlaces:
    offers: Path
    updater: Path


@dataclass(frozen=True)
class MachineOffer:
    release: Mapping[str, str]
    installer: str
    withdrawn: Sequence[str] = ()

    def document(self) -> str:
        release = {name: str(self.release[name]) for name in ("keyId", "payload", "signature")}
        return json.dumps({"release": release, "installer": self.installer, "withdrawn": list(self.withdrawn)})


def machine_places() -> MachinePlaces | None:
    if (place := os.environ.get(TEST_PLACE)) and not getattr(sys, "frozen", False):
        return MachinePlaces(Path(place) / "offers", Path(place) / "updater")
    if sys.platform == "win32":
        data = Path(os.environ.get("PROGRAMDATA", r"C:\ProgramData")) / "WorkspacePanel"
        return MachinePlaces(data / "Offers", data / "Updater")
    if sys.platform == "darwin":
        return MachinePlaces(MACOS_ROOT / "offers", MACOS_ROOT / "updater")
    return None


def person_key() -> str:
    """The first 16 hex digits of the sha256 of this person's account: DOMAIN\\name in lower case, or the uid."""
    if sys.platform == "win32":
        account = f"{os.environ.get('USERDOMAIN', '')}\\{getpass.getuser()}".lower()
    else:
        account = str(os.getuid())
    return sha256(account.encode()).hexdigest()[:16]


def offer_from(
    release: Mapping[str, str] | None, installer: str | None, withdrawn: Sequence[str]
) -> MachineOffer | None:
    if release is None or not installer or not installer.startswith("https://"):
        return None
    if not all(isinstance(release.get(name), str) for name in ("keyId", "payload", "signature")):
        return None
    return MachineOffer(release, installer, tuple(withdrawn))


def hand_over(offer: MachineOffer | None, policy: MachinePolicy | None = None) -> bool:
    """Leaves the updater the office's offer when IT and the person let it install by itself, or takes it back."""
    places = machine_places()
    if places is None or not places.offers.is_dir():
        return False
    path = places.offers / f"{person_key()}.json"
    if offer is None or (policy or machine_policy()).updates != "automatic":
        _take_back(path)
        return False
    text = offer.document()
    if _is_current(path, text):
        return False
    try:
        write_whole(path, text)
    except OSError as error:
        log.warning("The offer for the computer could not be left (%s).", type(error).__name__)
        return False
    log.info("The computer's updater was offered a release.")
    return True


def wake() -> None:
    """Starts the computer's updater when this person has an offer waiting: Archicad has just closed."""
    places = machine_places()
    path = places.offers / f"{person_key()}.json" if places else None
    if path is None or not path.is_file():
        return
    if sys.platform == "win32":
        _start_task()
    else:
        with contextlib.suppress(OSError):
            write_whole(path, path.read_text(encoding="utf-8"))


def installer_outcomes() -> list[InstallerOutcome]:
    places = machine_places()
    return read_outcomes(places.updater / OUTCOMES_FILE) if places else []


def _is_current(path: Path, text: str) -> bool:
    try:
        return path.read_text(encoding="utf-8") == text and time.time() - path.stat().st_mtime < REFRESH_SECONDS
    except (OSError, UnicodeDecodeError):
        return False


def _take_back(path: Path) -> None:
    try:
        path.unlink()
    except FileNotFoundError:
        return
    except OSError as error:
        log.warning("The offer for the computer could not be taken back (%s).", type(error).__name__)
        return
    log.info("The offer for the computer was taken back.")


def _start_task() -> None:
    command = [str(Path(os.environ.get("SYSTEMROOT", r"C:\Windows")) / "System32" / "schtasks.exe")]
    command += ["/Run", "/TN", f"\\{UPDATER_TASK}"]
    try:
        # nosemgrep: python.lang.security.audit.dangerous-subprocess-use-tainted-env-args.dangerous-subprocess-use-tainted-env-args  # noqa: E501
        done = subprocess.run(command, capture_output=True, timeout=WAKE_SECONDS, creationflags=0x08000000, check=False)
    except (OSError, subprocess.TimeoutExpired) as error:
        log.warning("The computer's updater could not be started (%s).", type(error).__name__)
        return
    if done.returncode != 0:
        log.warning("The computer's updater could not be started (%s).", done.returncode)
