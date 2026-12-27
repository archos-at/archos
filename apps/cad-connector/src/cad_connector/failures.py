import json
import logging
import threading
from datetime import UTC, datetime
from pathlib import Path

from pydantic import ValidationError

from cad_connector.machine_files import data_folder, place_of, write_whole
from cad_connector.wire import REPORT_FAILURES, Failure

log = logging.getLogger(__name__)
PENDING = "failures.json"
KEPT = 100


def _now() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _innermost(error: BaseException) -> BaseException:
    while isinstance(error, BaseExceptionGroup) and error.exceptions:
        error = error.exceptions[0]
    return error


class Failures:
    """What failed since the workspace last took a report: counted by kind and place, on disk so a crash keeps it."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self._lock = threading.Lock()
        self._noted: dict[tuple[str, str, str], Failure] = {}
        try:
            for one in json.loads(path.read_text(encoding="utf-8")):
                failure = Failure.model_validate(one)
                self._noted[(failure.kind, failure.place, failure.during)] = failure
        except (FileNotFoundError, ValueError, ValidationError, TypeError):
            self._noted = {}

    def note(self, error: BaseException, during: str, archicad_version: str | None = None) -> None:
        error = _innermost(error)
        kind, place, at = type(error).__name__, place_of(error), _now()
        if not place:
            return
        with self._lock:
            known = self._noted.get((kind, place, during))
            if known is not None:
                self._noted[(kind, place, during)] = known.model_copy(update={"count": known.count + 1, "last_at": at})
            elif len(self._noted) < KEPT:
                first = Failure(kind=kind, place=place, during=during, count=1, first_at=at, last_at=at)
                self._noted[(kind, place, during)] = first.model_copy(update={"archicad_version": archicad_version})
            self._write()

    def waiting(self) -> list[Failure]:
        with self._lock:
            return sorted(self._noted.values(), key=lambda one: one.first_at)[:REPORT_FAILURES]

    def sent(self, failures: list[Failure]) -> None:
        """What happened again while the report was on its way stays, counted from then on."""
        with self._lock:
            for one in failures:
                key = (one.kind, one.place, one.during)
                now = self._noted.get(key)
                if now is None or now.count <= one.count:
                    self._noted.pop(key, None)
                else:
                    self._noted[key] = now.model_copy(update={"count": now.count - one.count, "first_at": one.last_at})
            self._write()

    def _write(self) -> None:
        document = [one.model_dump(by_alias=True) for one in self._noted.values()]
        try:
            write_whole(self.path, json.dumps(document))
        except OSError as error:
            log.warning("What failed could not be written down (%s).", type(error).__name__)


_computer: Failures | None = None


def computer_failures() -> Failures:
    global _computer
    if _computer is None:
        _computer = Failures(data_folder() / PENDING)
    return _computer


def note_failure(error: BaseException, during: str, archicad_version: str | None = None) -> None:
    try:
        computer_failures().note(error, during, archicad_version)
    except Exception as failure:
        log.warning("A failure could not be noted (%s).", type(failure).__name__)
