from pathlib import Path

from PyInstaller.utils.hooks import collect_data_files, collect_submodules, copy_metadata

source = Path(SPECPATH).parent / "src"
bundled = ("cad_connector", "tapir_archicad_mcp", "multiconn_archicad")
described = ("cad-connector", "tapir-archicad-mcp", "multiconn-archicad", "mcp", "keyring")

analysis = Analysis(
    [str(source / "cad_connector" / "__main__.py")],
    pathex=[str(source)],
    datas=[
        *(file for name in bundled for file in collect_data_files(name)),
        *(file for name in described for file in copy_metadata(name)),
    ],
    hiddenimports=[*(name for package in (*bundled, "keyring.backends") for name in collect_submodules(package))],
    excludes=["tkinter", "pytest", "ifcopenshell", "cad_simulator", "jsonschema.benchmarks"],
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
