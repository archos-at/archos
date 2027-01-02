import asyncio
import os
import subprocess
import sys
from pathlib import Path

from cad_connector.step_touches import names_an_output
from cad_connector.wire import CallFailed, RevealInput

NOT_THERE = "The file is no longer there, or this computer cannot reach its folder."


async def reveal(wanted: RevealInput) -> dict:
    """Opens the folder of a file Archicad wrote, with the file selected. It never opens the file itself."""
    if not names_an_output(wanted.path):
        raise CallFailed("invalid", "That is not the whole path of a file Archicad writes.")
    path = Path(wanted.path)
    if not await asyncio.to_thread(path.exists):
        raise CallFailed("invalid", NOT_THERE)
    try:
        await asyncio.to_thread(_open, _command(path))
    except OSError as error:
        raise CallFailed("unavailable", "This computer did not open the folder.") from error
    return {"revealed": True}


def _command(path: Path) -> str | list[str]:
    if sys.platform == "win32":
        explorer = Path(os.environ.get("SYSTEMROOT", r"C:\Windows")) / "explorer.exe"
        return f'"{explorer}" /select,"{path}"'
    return ["/usr/bin/open", "-R", str(path)]


def _open(command: str | list[str]) -> None:
    subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
