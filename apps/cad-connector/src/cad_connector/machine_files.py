import json
import logging
import os
import sys
import tempfile
import time
import traceback
from hashlib import sha256
from logging.handlers import RotatingFileHandler
from pathlib import Path

from cad_connector.product import DEFAULT_WORKSPACE, PRODUCT_NAME

LOG_BYTES, LOG_FILES = 1_000_000, 3
REPLACE_TRIES, REPLACE_PAUSE_SECONDS = 20, 0.02
LOG_FORMAT = "%(asctime)s %(levelname)s %(name)s: %(message)s"


def place_of(error: Exception) -> str:
    """Where it failed, without its text: a message can quote the model."""
    return " < ".join(
        f"{Path(at.filename).name}:{at.lineno}" for at in reversed(traceback.extract_tb(error.__traceback__)[-4:])
    )


def data_folder() -> Path:
    if folder := os.environ.get("CAD_CONNECTOR_HOME"):
        base = Path(folder)
    elif sys.platform == "win32":
        base = Path(os.environ["LOCALAPPDATA"]) / PRODUCT_NAME / "Connector"
    elif sys.platform == "darwin":
        base = Path.home() / "Library" / "Application Support" / PRODUCT_NAME / "Connector"
    else:
        state = os.environ.get("XDG_STATE_HOME") or Path.home() / ".local" / "state"
        base = Path(state) / "cad-connector"
    base.mkdir(parents=True, exist_ok=True)
    return base


def log_to_file(level: int = logging.INFO) -> Path:
    path = data_folder() / "connector.log"
    handler = RotatingFileHandler(path, maxBytes=LOG_BYTES, backupCount=LOG_FILES, encoding="utf-8")
    handler.setFormatter(logging.Formatter(LOG_FORMAT))
    logging.getLogger("cad_connector").setLevel(level)
    logging.getLogger("cad_connector").addHandler(handler)
    return path


def for_workspace(origin: str, name: str) -> Path:
    return data_folder() / f"{sha256(origin.encode()).hexdigest()[:12]}.{name}"


def remembered_workspace() -> str:
    path = data_folder() / "settings.json"
    if not path.exists():
        return DEFAULT_WORKSPACE
    return json.loads(path.read_text(encoding="utf-8"))["workspace"]


def remember_workspace(origin: str) -> None:
    write_whole(data_folder() / "settings.json", json.dumps({"workspace": origin}))


def write_whole(path: Path, text: str) -> None:
    with tempfile.NamedTemporaryFile("w", dir=path.parent, delete=False, encoding="utf-8") as draft:
        draft.write(text)
    _replace(Path(draft.name), path)


def _replace(draft: Path, path: Path) -> None:
    for _ in range(REPLACE_TRIES):
        try:
            draft.replace(path)
            return
        except PermissionError:
            time.sleep(REPLACE_PAUSE_SECONDS)
    draft.unlink()
    raise PermissionError(f"{path.name} is held open by another program.")
