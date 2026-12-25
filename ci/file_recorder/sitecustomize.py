import os
import sys

LOG = os.environ.get("RECORD_FILES")


def _touched(event: str, args: tuple) -> tuple[str, object] | None:
    if event == "open":
        return ("written" if (args[2] or 0) & (os.O_WRONLY | os.O_RDWR) else "read"), args[0]
    if event == "os.rename":
        return "written", args[1]
    return None


def _record_in(log: int):
    def record(event: str, args: tuple) -> None:
        touched = _touched(event, args)
        if touched is not None and isinstance(touched[1], (str, bytes, os.PathLike)):
            os.write(log, f"{touched[0]} {os.path.abspath(os.fsdecode(touched[1]))}\n".encode())

    return record


if LOG:
    sys.addaudithook(_record_in(os.open(LOG, os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o600)))
