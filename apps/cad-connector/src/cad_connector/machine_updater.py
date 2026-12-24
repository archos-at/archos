import contextlib
import json
import logging
import os
import re
import shlex
import stat
import subprocess
import sys
import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from logging.handlers import RotatingFileHandler
from pathlib import Path
from typing import NoReturn

from cad_connector.machine_download import NotTaken, clean, fetch, matches
from cad_connector.machine_files import LOG_FORMAT
from cad_connector.machine_offer import MACOS_ROOT
from cad_connector.machine_outcomes import FILE as OUTCOMES_FILE, InstallerOutcome, Outcome, OutcomeBook
from cad_connector.machine_policy import MachinePolicy, computer_policy
from cad_connector.signed_release import (
    DOTTED,
    PINNED,
    Keys,
    Release,
    Untrusted,
    is_later,
    keys_from,
    numbers_of,
    verified,
)

log = logging.getLogger(__name__)

SYSTEM = "macos"
OFFER_MAX_BYTES = 65536
OFFER_FRESH = timedelta(days=7)
GRACE_SECONDS = 120
POLL_SECONDS = 5
ARCHICAD = re.compile(r"\.app/Contents/MacOS/archicad$", re.IGNORECASE)
INSTALLER = "/usr/sbin/installer"
INSTALLERS = (INSTALLER, "/System/Library/CoreServices/Installer.app/Contents/MacOS/Installer")
APPLE_TRUSTED = "Status: signed by a developer certificate issued by Apple"
TEAM = re.compile(r"^\s*1\. Developer ID Installer: .+ \(([A-Z0-9]{10})\)\s*$", re.MULTILINE)
MOMENT = "@moment@"
FINISHER = r"""
package="$1" outcomes="$2" version="$3" settings="$4" log="$5" program="$6"
"$program" -pkg "$package" -target / >> "$log" 2>&1
code=$?
installed="$(sed -n "s/^package_version=//p" "$settings" 2> /dev/null | tr -d "'")"
if [ "$code" = 0 ] && [ "$installed" = "$version" ]; then line="$7"
elif [ "$code" = 0 ]; then line="$8"
else line="$9"; fi
printf '%s\n' "${line/@moment@/$(date -u +%Y-%m-%dT%H:%M:%SZ)}" >> "$outcomes"
echo "$(date) installer ended with $code: $line" >> "$log"
rm -f "$package"
"""
Ending = tuple[Outcome, str | None]
ENDINGS: tuple[Ending, ...] = (("installed", None), ("failed", "not_installed"), ("failed", "installer"))


@dataclass(frozen=True)
class Offered:
    release: Release
    installer: str


class Mac:
    def busy(self) -> str | None:
        listed = subprocess.run(["/bin/ps", "-axwwo", "comm="], capture_output=True, text=True, check=False)
        programs = [one.strip() for one in listed.stdout.splitlines()]
        if any(ARCHICAD.search(one) for one in programs):
            return "Archicad is open"
        if any(one in INSTALLERS for one in programs):
            return "another installation runs"
        return None

    def team_of(self, package: Path) -> str | None:
        checked = subprocess.run(
            ["/usr/sbin/pkgutil", "--check-signature", str(package)], capture_output=True, text=True, check=False
        )
        if checked.returncode != 0 or APPLE_TRUSTED not in checked.stdout:
            return None
        found = TEAM.search(checked.stdout)
        return found.group(1) if found else None

    def finish(self, package: Path, version: str, state: Path, kept_open: int) -> NoReturn:
        """The installer replaces this connector: a shell waits for it and writes how it ended, holding the lock."""
        os.set_inheritable(kept_open, True)
        logging.shutdown()
        os.execv("/bin/bash", ["bash", "-c", FINISHER, "finisher", *finisher_arguments(package, version, state)])


def finisher_arguments(package: Path, version: str, state: Path, program: str = INSTALLER) -> list[str]:
    updater = state / "updater"
    places = [package, updater / OUTCOMES_FILE, version, state / "settings.sh", updater / "updater.log"]
    lines = [InstallerOutcome(version=version, outcome=one, reason=why, at=MOMENT).line() for one, why in ENDINGS]
    return [*map(str, places), program, *lines]


@dataclass
class MachineUpdate:
    state: Path
    mac: Mac = field(default_factory=Mac)
    policy: Callable[[], MachinePolicy] = computer_policy
    now: Callable[[], datetime] = lambda: datetime.now(UTC)
    owner: int = 0
    grace_seconds: float = GRACE_SECONDS
    kept_open: int = -1

    @property
    def updater(self) -> Path:
        return self.state / "updater"

    @property
    def downloads(self) -> Path:
        return self.updater / "downloads"

    def once(self) -> str:
        book = OutcomeBook(self.updater / OUTCOMES_FILE)
        book.settle_interrupted(self.now())
        policy = self.policy()
        if policy.updates != "automatic":
            clean(self.downloads, None)
            return f"updates are {policy.updates} here"
        installed = self.installed().get("package_version", "")
        if not DOTTED.match(installed):
            return "nothing is installed"
        offered = best_offer(read_offers(self.state / "offers", self.now()), self.keys(), installed)
        if offered is None:
            clean(self.downloads, None)
            return "no later release is offered"
        version = offered.release.version
        if self.now() < offered.release.published_at + timedelta(days=policy.update_delay_days):
            return f"{version} waits for the delay IT set"
        if self.now() < book.next_try(version):
            return f"{version} failed before and is tried again later"
        return self._take(offered, book)

    def _take(self, offered: Offered, book: OutcomeBook) -> str:
        version, artifact = offered.release.version, offered.release.installer
        self.downloads.mkdir(mode=0o700, exist_ok=True)
        try:
            package = fetch(offered.installer, artifact, self.downloads, ".pkg")
        except NotTaken as error:
            book.add(version, "failed", error.reason, self.now())
            return f"{version} could not be fetched: {error}"
        clean(self.downloads, package)
        refusal = self._refusal(package, offered.release)
        if refusal is not None:
            package.unlink(missing_ok=True)
            book.add(version, "failed", refusal, self.now())
            return f"{version} was refused: {refusal}"
        if not self._wait_until_free():
            if not book.last_is(version, "staged"):
                book.add(version, "staged", None, self.now())
            return f"{version} waits until Archicad is closed"
        book.add(version, "started", None, self.now())
        return self.mac.finish(package, version, self.state, self.kept_open)

    def _refusal(self, package: Path, release: Release) -> str | None:
        if not matches(package, release.installer):
            return "checksum"
        team = self.installed().get("package_team", "")
        if team and self.mac.team_of(package) != team:
            return "publisher"
        return None

    def _wait_until_free(self) -> bool:
        until = time.monotonic() + self.grace_seconds
        while (busy := self.mac.busy()) is not None:
            if time.monotonic() >= until:
                log.info("Not now: %s.", busy)
                return False
            time.sleep(POLL_SECONDS)
        return True

    def installed(self) -> dict[str, str]:
        try:
            lines = (self.state / "settings.sh").read_text(encoding="utf-8").splitlines()
        except OSError:
            return {}
        said = (line.partition("=") for line in lines)
        return {name: " ".join(shlex.split(value)) for name, sign, value in said if sign}

    def keys(self) -> Keys:
        keys = dict(PINNED)
        placed = self.state / "release-keys.json"
        with contextlib.suppress(FileNotFoundError):
            if not is_kept_by(placed, self.owner, directory=False):
                raise PermissionError(f"{placed} may be written by others")
            placed_keys = json.loads(placed.read_text(encoding="utf-8"))
            keys |= {name: text for name, text in placed_keys.items() if name not in PINNED}
        return keys_from(keys)


def is_kept_by(path: Path, owner: int, directory: bool, shared: bool = False) -> bool:
    """Owned by `owner`, no link, and writable by nobody else, unless `shared`: then only with the sticky bit."""
    status = os.lstat(path)
    kind = stat.S_ISDIR(status.st_mode) if directory else stat.S_ISREG(status.st_mode)
    others_write = status.st_mode & (stat.S_IWGRP | stat.S_IWOTH)
    return kind and status.st_uid == owner and (not others_write or (shared and bool(status.st_mode & stat.S_ISVTX)))


def read_offers(folder: Path, now: datetime) -> list[dict]:
    try:
        names = [one.name for one in os.scandir(folder) if one.name.endswith(".json")]
    except OSError as error:
        log.warning("No offers can be read: %s", type(error).__name__)
        return []
    return [offer for name in sorted(names) if (offer := _offer(folder / name, now)) is not None]


def _offer(path: Path, now: datetime) -> dict | None:
    try:
        descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except OSError:
        return None
    with os.fdopen(descriptor, "rb") as file:
        status = os.fstat(descriptor)
        old = datetime.fromtimestamp(status.st_mtime, UTC) < now - OFFER_FRESH
        if not stat.S_ISREG(status.st_mode) or status.st_size > OFFER_MAX_BYTES or old:
            return None
        text = file.read(OFFER_MAX_BYTES + 1)
    try:
        said = json.loads(text)
    except ValueError:
        log.info("Passed over %s: not JSON.", path.name)
        return None
    return said if isinstance(said, dict) else None


def best_offer(offers: Iterable[dict], keys: Keys, installed: str) -> Offered | None:
    """The latest release this computer verifies that is later than the installed one and withdrawn by no offer."""
    offers = list(offers)
    withdrawn = {numbers_of(one) for offer in offers for one in _listed(offer.get("withdrawn")) if DOTTED.match(one)}
    taken: list[Offered] = []
    for offer in offers:
        address = offer.get("installer")
        if not isinstance(address, str) or not address.startswith("https://"):
            continue
        try:
            release = verified(offer.get("release"), keys, SYSTEM)
        except Untrusted as error:
            log.info("A release was refused: %s.", error)
            continue
        if is_later(release.version, installed) and numbers_of(release.version) not in withdrawn:
            taken.append(Offered(release, address))
    return max(taken, key=lambda one: numbers_of(one.release.version), default=None)


def _listed(said: object) -> list[str]:
    return [one for one in said if isinstance(one, str)] if isinstance(said, list) else []


def run_machine_update() -> int:
    if sys.platform != "darwin" or os.geteuid() != 0:
        print("Only root on macOS runs the computer's updater; on Windows the installer's own updater does.")
        return 2
    state = MACOS_ROOT
    places = [(state, False), (state / "offers", True), (state / "updater", False)]
    if not all(is_kept_by(path, 0, directory=True, shared=shared) for path, shared in places):
        print(f"{state} is not as the installer left it, so nothing is updated.")
        return 3
    log_file = state / "updater" / "updater.log"
    handler = RotatingFileHandler(log_file, maxBytes=1_000_000, backupCount=1, encoding="utf-8")
    handler.setFormatter(logging.Formatter(LOG_FORMAT))
    logging.getLogger("cad_connector").setLevel(logging.INFO)
    logging.getLogger("cad_connector").addHandler(handler)
    return _run_alone(state)


def _run_alone(state: Path) -> int:
    import fcntl

    descriptor = os.open(state / "updater" / "lock", os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    try:
        fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        return 0
    try:
        log.info("%s", MachineUpdate(state, kept_open=descriptor).once())
    except (OSError, ValueError) as error:
        log.exception("The update stopped: %s", type(error).__name__)
        return 1
    return 0
