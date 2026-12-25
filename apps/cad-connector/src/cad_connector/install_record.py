import logging
import os
import sys
from pathlib import Path

from pydantic import ValidationError

from cad_connector.machine_files import for_workspace, write_whole
from cad_connector.wire import InstallRecord

log = logging.getLogger(__name__)
FOLDER, RECORD = "WorkspacePanel", "install-outcome.json"
REPORTED = "install-reported.json"


def install_record_path() -> Path | None:
    """Where the installer leaves its record (contracts/cad-install-outcome.json); none where no installer runs."""
    if written := os.environ.get("CAD_CONNECTOR_INSTALL_RECORD"):
        return Path(written)
    if sys.platform == "win32":
        return Path(os.environ.get("PROGRAMDATA") or r"C:\ProgramData") / FOLDER / RECORD
    if sys.platform == "darwin":
        return Path("/Library/Application Support") / FOLDER / RECORD
    return None


def last_install() -> InstallRecord | None:
    path = install_record_path()
    try:
        return InstallRecord.model_validate_json(path.read_bytes()) if path else None
    except FileNotFoundError:
        return None
    except (OSError, ValueError, ValidationError) as error:
        log.warning("The installer's record could not be read (%s).", type(error).__name__)
        return None


def installed_addon() -> str | None:
    record = last_install()
    return record.installed if record else None


class InstallsReported:
    def __init__(self, origin: str) -> None:
        self.path = for_workspace(origin, REPORTED)

    def unreported(self, record: InstallRecord | None) -> list[InstallRecord]:
        if record is None:
            return []
        try:
            told = self.path.read_text(encoding="utf-8")
        except (FileNotFoundError, UnicodeDecodeError):
            told = ""
        return [] if told == record.model_dump_json(by_alias=True) else [record]

    def reported(self, records: list[InstallRecord]) -> None:
        for one in records:
            write_whole(self.path, one.model_dump_json(by_alias=True))
