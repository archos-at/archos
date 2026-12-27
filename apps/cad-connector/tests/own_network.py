import os
import socket
import struct
import subprocess
import sys
from pathlib import Path

from multiconn_archicad.constants import DEFAULT_PORT_RANGE

BRING_UP, IS_UP = 0x8914, 1
PROBE = ("unshare", "-rn", "ip", "link", "set", "lo", "up")


def keep_away_from_archicad() -> None:
    """The connector works in every Archicad it finds on this computer: a test run must find only its simulators."""
    if _can_have_its_own():
        _move_into_its_own()
    for port in DEFAULT_PORT_RANGE:
        with socket.socket() as one:
            one.settimeout(1)
            if one.connect_ex(("127.0.0.1", port)) == 0:
                raise RuntimeError(f"Port {port} answers. Close Archicad and every simulator: a test changes models.")


def _can_have_its_own() -> bool:
    try:
        return sys.platform == "linux" and subprocess.run(PROBE, capture_output=True).returncode == 0
    except FileNotFoundError:
        return False


def _move_into_its_own() -> None:
    from fcntl import ioctl

    user, group = os.getuid(), os.getgid()
    os.unshare(os.CLONE_NEWUSER | os.CLONE_NEWNET)
    Path("/proc/self/setgroups").write_text("deny")
    Path("/proc/self/uid_map").write_text(f"{user} {user} 1")
    Path("/proc/self/gid_map").write_text(f"{group} {group} 1")
    with socket.socket() as one:
        ioctl(one, BRING_UP, struct.pack("16sh22x", b"lo", IS_UP))
