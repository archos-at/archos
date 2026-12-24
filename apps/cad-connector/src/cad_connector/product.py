import json
from importlib.metadata import version
from importlib.resources import files  # nosemgrep: python.lang.compatibility.python37.python37-compatibility-importlib2

IDENTITY = json.loads((files("cad_connector") / "identity.json").read_text(encoding="utf-8"))
PRODUCT_NAME: str = IDENTITY["name"]
DEFAULT_WORKSPACE = f"https://app.{IDENTITY['domain']}"
BUILD_NUMBER_FILE = files("cad_connector") / "build_number"


def version_of_build(release: str, build_number: str | None) -> str:
    return f"{release}.{0 if build_number is None else int(build_number)}"


CONNECTOR_VERSION = version_of_build(
    version("cad-connector"), BUILD_NUMBER_FILE.read_text(encoding="utf-8") if BUILD_NUMBER_FILE.is_file() else None
)
