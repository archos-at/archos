#!/usr/bin/env python3
import json
import os
import plistlib
import shutil
import sys
import time
import unicodedata
import uuid
import zipfile
from pathlib import Path

NAME, GIVEN = Path(sys.argv[0]).name, sys.argv[1:]
STATE = Path(sys.argv[0]).parent


def ditto() -> None:
    if (STATE / "ditto-fails").exists():
        sys.exit(1)
    if GIVEN[:2] == ["-x", "-k"]:
        zipfile.ZipFile(GIVEN[2]).extractall(GIVEN[3])
    else:
        shutil.copytree(GIVEN[0], GIVEN[1], symlinks=True, dirs_exist_ok=True)


def defaults() -> None:
    if GIVEN[:2] == ["read", "-g"]:
        print('(\n    "de-AT"\n)')
    else:
        print(plistlib.loads(Path(f"{GIVEN[1]}.plist").read_bytes())[GIVEN[2]])


def iconv() -> None:
    sys.stdout.write(unicodedata.normalize("NFC", sys.stdin.read()))


def ps() -> None:
    running = STATE / "running"
    print("/sbin/launchd")
    print(running.read_text() if running.exists() else "/usr/sbin/cron")


def osascript() -> None:
    with (STATE / "osascript.log").open("a") as log:
        log.write("\n".join(GIVEN) + "\n")
    while GIVEN[-1:] == ["workspace-panel-waits-for-archicad"] and not (STATE / "cancelled").exists():
        time.sleep(0.05)


def launchctl() -> None:
    os.execvp(GIVEN[2], GIVEN[2:])


def sudo() -> None:
    """As IT's tools run it: without -H the home folder stays the one of whoever called, here root's."""
    own_home = GIVEN[0] == "-H"
    person, *command = GIVEN[2:] if own_home else GIVEN[1:]
    os.environ["HOME"] = str(STATE.parent / "disk" / (f"Users/{person}" if own_home else "var/root"))
    with (STATE / "sudo.log").open("a") as log:
        log.write(" ".join(command) + "\n")
    if shutil.which(command[0]) is None:
        sys.exit(1)
    os.execvp(command[0], command)


def curl() -> None:
    with (STATE / "curl.log").open("a") as log:
        log.write(json.dumps(GIVEN) + "\n")


def uuidgen() -> None:
    print(str(uuid.uuid4()).upper())


SAYS = {"stat": "somebody", "id": "501", "sysctl": "1"}
if NAME in SAYS:
    print(SAYS[NAME])
else:
    {one.__name__: one for one in (ditto, defaults, iconv, ps, osascript, launchctl, sudo, curl, uuidgen)}[NAME]()
