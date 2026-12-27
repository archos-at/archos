import os
import sys

_log: int | None = None


def record_in(path: str) -> None:
    global _log
    recording = _log is not None
    _log = os.open(path, os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o600)
    os.environ["RECORD_FILES"] = path
    if not recording:
        sys.addaudithook(_record)


def _touched(event: str, args: tuple) -> tuple[str, object] | None:
    if event == "open":
        return ("written" if (args[2] or 0) & (os.O_WRONLY | os.O_RDWR) else "read"), args[0]
    if event == "os.rename":
        return "written", args[1]
    return None


def _record(event: str, args: tuple) -> None:
    touched = _touched(event, args)
    if touched is not None and isinstance(touched[1], (str, bytes, os.PathLike)):
        os.write(_log, f"{touched[0]} {os.path.abspath(os.fsdecode(touched[1]))}\n".encode())


if named := os.environ.get("RECORD_FILES"):
    record_in(named)
