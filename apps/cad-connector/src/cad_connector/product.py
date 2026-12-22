import json
from importlib.metadata import version
from importlib.resources import files  # nosemgrep: python.lang.compatibility.python37.python37-compatibility-importlib2

IDENTITY = json.loads((files("cad_connector") / "identity.json").read_text(encoding="utf-8"))
PRODUCT_NAME: str = IDENTITY["name"]
DEFAULT_WORKSPACE = f"https://app.{IDENTITY['domain']}"
CONNECTOR_VERSION = version("cad-connector")
