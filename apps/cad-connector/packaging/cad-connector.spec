import argparse
import sys
from pathlib import Path

from PyInstaller.utils.hooks import collect_data_files, collect_submodules, copy_metadata


def build_number(text: str) -> int:
    if not (text.isascii() and text.isdigit()):
        raise argparse.ArgumentTypeError(f"a build number is a whole number from 0, not {text!r}")
    return int(text)


given = argparse.ArgumentParser(prog="cad-connector.spec", description="Freezes the connector. Pass these after --.")
given.add_argument("--build", type=build_number, default=0, help="the number of this build, larger for every later one")
told = Path(workpath) / "build_number"
told.write_text(str(given.parse_args(sys.argv[1:]).build), encoding="utf-8")

source = Path(SPECPATH).parent / "src"
bundled = ("cad_connector", "tapir_archicad_mcp", "multiconn_archicad")
sys.path.insert(0, str(source))
from cad_connector.official_server_process import LEFT_OUT, SHAPES

licences = copy_metadata("cad-connector", recursive=True)

analysis = Analysis(
    [str(source / "cad_connector" / "__main__.py")],
    pathex=[str(source)],
    datas=[
        *(file for name in bundled for file in collect_data_files(name)),
        *((file, to) for file, to in licences if not to.startswith(LEFT_OUT)),
        (str(told), "cad_connector"),
    ],
    hiddenimports=[*(name for package in (*bundled, "keyring.backends") for name in collect_submodules(package))],
    excludes=[*LEFT_OUT, SHAPES, "tkinter", "pytest", "ifcopenshell", "cad_simulator", "jsonschema.benchmarks"],
)
program = EXE(
    PYZ(analysis.pure),
    analysis.scripts,
    exclude_binaries=True,
    name="cad-connector",
    console=True,
    upx=False,
)
COLLECT(program, analysis.binaries, analysis.datas, name="cad-connector", upx=False)
