import json
import logging
import re
from dataclasses import asdict, dataclass, fields
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Literal

from cad_connector.signed_release import DOTTED

log = logging.getLogger(__name__)

FILE = "outcomes.jsonl"
KEPT = 20
OUTCOMES = ("staged", "started", "installed", "failed", "rolled_back")
REASONS = (
    "download",
    "size",
    "checksum",
    "publisher",
    "installer",
    "file_in_use",
    "disk_full",
    "no_archicad",
    "not_installed",
    "interrupted",
    "timeout",
    "tapir_unsuitable",
)
FAILED = ("failed", "rolled_back")
INSTANT = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$")
LONGEST_PAUSE = timedelta(hours=24)
Outcome = Literal["staged", "started", "installed", "failed", "rolled_back"]


@dataclass(frozen=True, kw_only=True)
class InstallerOutcome:
    """One line of the computer's outcome file: exactly an entry of the sync request's `updates`, in its order."""

    version: str
    part: Literal["installer"] = "installer"
    outcome: Outcome
    reason: str | None
    at: str

    def line(self) -> str:
        return json.dumps(asdict(self), separators=(",", ":"))

    @property
    def when(self) -> datetime:
        return datetime.fromisoformat(self.at.replace("Z", "+00:00"))


FIELDS = tuple(one.name for one in fields(InstallerOutcome))


def moment(now: datetime) -> str:
    return now.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def read_outcomes(path: Path) -> list[InstallerOutcome]:
    try:
        text = path.read_text(encoding="utf-8")
    except (FileNotFoundError, PermissionError, UnicodeDecodeError):
        return []
    return [one for line in text.splitlines() if (one := _outcome(line)) is not None]


def _outcome(line: str) -> InstallerOutcome | None:
    try:
        said = json.loads(line)
    except ValueError:
        return None
    if not isinstance(said, dict) or said.get("part") != "installer" or said.get("outcome") not in OUTCOMES:
        return None
    one = InstallerOutcome(**{name: said.get(name) for name in FIELDS})
    if not isinstance(one.version, str) or not DOTTED.match(one.version):
        return None
    if not isinstance(one.at, str) or not INSTANT.match(one.at):
        return None
    return one if one.reason is None or one.reason in REASONS else None


class OutcomeBook:
    def __init__(self, path: Path) -> None:
        self.path = path
        self.lines = read_outcomes(path)

    def add(self, version: str, outcome: Outcome, reason: str | None, now: datetime) -> None:
        log.info("Outcome for %s: %s%s", version, outcome, f" ({reason})" if reason else "")
        made = InstallerOutcome(version=version, outcome=outcome, reason=reason, at=moment(now))
        self.lines = [*self.lines, made][-KEPT:]
        draft = self.path.with_name(self.path.name + ".new")
        draft.write_text("".join(one.line() + "\n" for one in self.lines), encoding="utf-8")
        draft.chmod(0o644)
        draft.replace(self.path)

    def last_is(self, version: str, outcome: Outcome) -> bool:
        mine = [one for one in self.lines if one.version == version]
        return bool(mine) and mine[-1].outcome == outcome

    def next_try(self, version: str) -> datetime:
        """After a failure the next try waits an hour, after each further one twice as long, never more than a day."""
        failures = []
        for one in reversed([one for one in self.lines if one.version == version]):
            if one.outcome == "installed":
                break
            if one.outcome in FAILED:
                failures.append(one)
        if not failures:
            return datetime.min.replace(tzinfo=UTC)
        pause = timedelta(hours=2 ** min(len(failures) - 1, 10))
        return failures[0].when + min(pause, LONGEST_PAUSE)

    def settle_interrupted(self, now: datetime) -> None:
        """A run that started an installer and never told how it ended was cut off, by a power cut or a restart."""
        if self.lines and self.lines[-1].outcome == "started":
            self.add(self.lines[-1].version, "failed", "interrupted", now)
