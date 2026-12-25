import json
from pathlib import Path

REPOSITORY = Path(__file__).parents[3]
CONNECTOR = json.loads((REPOSITORY / "contracts" / "cad-connector.json").read_text(encoding="utf-8"))
PIPE = json.loads((REPOSITORY / "contracts" / "cad-addon-pipe.json").read_text(encoding="utf-8"))
