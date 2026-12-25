import sys

from cad_connector.process_guard import end_with_parent

ARGUMENT = "official-mcp-server"


def run_official_server(arguments: list[str]) -> None:
    end_with_parent()
    sys.argv = ["archicad-tapir-server", *arguments]
    from tapir_archicad_mcp.server import main

    main()
