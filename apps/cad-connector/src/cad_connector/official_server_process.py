import sys

from cad_connector import no_shape_functions
from cad_connector.process_guard import end_with_parent

ARGUMENT = "official-mcp-server"
SHAPES = "tapir_archicad_mcp.results.shapes"
LEFT_OUT = ("shapely", "numpy")


def run_official_server(arguments: list[str]) -> None:
    end_with_parent()
    sys.argv = ["archicad-tapir-server", *arguments]
    sys.modules[SHAPES] = no_shape_functions
    from tapir_archicad_mcp.server import main

    main()
