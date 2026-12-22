import argparse
import hashlib
import json
import shutil
import urllib.request
import zipfile
from pathlib import Path

FOLDER = Path(__file__).resolve().parent.parent
DEVKIT_URL = "https://github.com/GRAPHISOFT/archicad-api-devkit/releases/download/{release}/API.Development.Kit.WIN.{release}.zip"
TAPIR_URL = "https://github.com/ENZYME-APD/tapir-archicad-automation/releases/download/{version}/{name}"


def download(url: str, sha256: str, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    if not target.exists():
        partial = target.with_name(f"{target.name}.part")
        # nosemgrep: python.lang.security.audit.dynamic-urllib-use-detected.dynamic-urllib-use-detected
        with urllib.request.urlopen(url, timeout=60) as response, partial.open("wb") as file:
            shutil.copyfileobj(response, file)
        partial.replace(target)
    with target.open("rb") as file:
        found = hashlib.file_digest(file, "sha256").hexdigest()
    if found != sha256:
        target.unlink()
        raise SystemExit(f"{url}\nexpected sha256 {sha256}\nfound           {found}")
    print(f"{found}  {target}")


def fetch_devkit(pins: dict, archicad: str, out: Path) -> None:
    pin = pins["devkits"][archicad]
    archive = out / f"devkit-{archicad}.zip"
    download(DEVKIT_URL.format(release=pin["release"]), pin["sha256"], archive)
    with zipfile.ZipFile(archive) as opened:
        needed = [name for name in opened.namelist() if name.startswith("Support/")]
        opened.extractall(out / f"devkit-{archicad}", needed)


def fetch_tapir(pins: dict, archicad: str, out: Path) -> None:
    pin = pins["tapir"]
    name = f"TapirAddOn_AC{archicad}_Win.apx"
    download(TAPIR_URL.format(version=pin["version"], name=name), pin["sha256"][archicad], out / name)


def main() -> None:
    parser = argparse.ArgumentParser(description="Downloads a pinned dependency and checks its SHA-256.")
    parser.add_argument("what", choices=["devkit", "tapir"])
    parser.add_argument("archicad", nargs="+")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    pins = json.loads((FOLDER / "addon.json").read_text(encoding="utf-8"))
    fetch = fetch_devkit if args.what == "devkit" else fetch_tapir
    for archicad in args.archicad:
        fetch(pins, archicad, args.out)


if __name__ == "__main__":
    main()
