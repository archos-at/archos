import json
import logging
import threading
from datetime import UTC, datetime
from pathlib import Path

from pydantic import ValidationError

from cad_connector.machine_files import write_whole
from cad_connector.wire import MOST_OUTCOMES_A_SYNC, UpdateOutcome, UpdateOutcomeKind, UpdatePart

log = logging.getLogger(__name__)
MOST_REMEMBERED = 200


def moment() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


class UpdateOutbox:
    """Outcomes of updates the workspace has not heard of, kept on disk until a sync that carries them is accepted."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.lock = threading.Lock()

    def pending(self) -> list[UpdateOutcome]:
        with self.lock:
            return self._read()[0][:MOST_OUTCOMES_A_SYNC]

    def add(
        self,
        version: str,
        part: UpdatePart,
        outcome: UpdateOutcomeKind,
        reason: str | None = None,
        once: bool = True,
        at: str | None = None,
    ) -> bool:
        """Once: the same outcome of the same version and reason is told only the first time, also across restarts."""
        told = UpdateOutcome(version=version, part=part, outcome=outcome, reason=reason, at=at or moment())
        key = f"{version}/{part}/{outcome}/{reason or ''}"
        with self.lock:
            pending, remembered = self._read()
            if once and key in remembered:
                return False
            log.info("Update %s of %s %s: %s.", outcome, part, version, reason or "no reason")
            self._write([*pending, told][-MOST_REMEMBERED:], [*remembered, key][-MOST_REMEMBERED:])
            return True

    def told(self, sent: list[UpdateOutcome]) -> None:
        if not sent:
            return
        with self.lock:
            pending, remembered = self._read()
            self._write([one for one in pending if one not in sent], remembered)

    def _read(self) -> tuple[list[UpdateOutcome], list[str]]:
        try:
            kept = json.loads(self.path.read_text(encoding="utf-8"))
            return [UpdateOutcome.model_validate(one) for one in kept["pending"]], [str(one) for one in kept["once"]]
        except FileNotFoundError:
            return [], []
        except (ValueError, KeyError, TypeError, ValidationError):
            log.warning("The outcomes of updates could not be read; they start anew.")
            return [], []

    def _write(self, pending: list[UpdateOutcome], remembered: list[str]) -> None:
        document = {"pending": [one.model_dump(by_alias=True) for one in pending], "once": remembered}
        write_whole(self.path, json.dumps(document))
