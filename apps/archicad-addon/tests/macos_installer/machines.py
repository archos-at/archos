import os
import plistlib
import shutil
import subprocess
import sys
import time
import zipfile
from pathlib import Path

FOLDER = Path(__file__).resolve().parent.parent.parent
SUPPORT = "Library/Application Support/WorkspacePanel"
STAND_INS = (
    "ditto",
    "defaults",
    "iconv",
    "ps",
    "osascript",
    "launchctl",
    "sudo",
    "stat",
    "id",
    "sysctl",
    "curl",
    "uuidgen",
)
WAITING_PROGRAM = "#include <unistd.h>\nint main (void) { return pause (); }\n"


def bundle_files(name: str, version: str) -> dict[str, bytes]:
    return {
        f"{name}.bundle/Contents/Info.plist": plistlib.dumps({"CFBundleShortVersionString": version}),
        f"{name}.bundle/Contents/MacOS/{name}": name.encode(),
    }


def write_all(folder: Path, files: dict[str, bytes]) -> None:
    for name, contents in files.items():
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        (folder / name).write_bytes(contents)


REPORT_ANNOUNCED = "Reporting to "


class ScriptedMachine:
    """The scripts of the package, run on a stand-in disk with stand-ins for the tools only macOS has."""

    def __init__(self, scratch: Path):
        self.root, self.tools, self.built = scratch / "disk", scratch / "tools", scratch / "built"
        self.later = scratch / "later"
        self.tapir, self.log, self.reports_sent = scratch / "tapir", "", 0
        self.root.mkdir()
        self.tools.mkdir()
        for name in STAND_INS:
            shutil.copy(Path(__file__).parent / "stand_in_tool.py", self.tools / name)
            (self.tools / name).chmod(0o755)
        self._stage(scratch)

    def _stage(self, scratch: Path) -> None:
        self.tapir.mkdir()
        for archicad in range(25, 31):
            write_all(scratch / "panels", bundle_files(f"WorkspacePanel_AC{archicad}", "1.0"))
            with zipfile.ZipFile(self.tapir / f"TapirAddOn_AC{archicad}_Mac.zip", "w") as archive:
                for name, contents in bundle_files(f"TapirAddOn_AC{archicad}_Mac", "3.1.0").items():
                    archive.writestr(name, contents)
        for processor in ("arm64", "x86_64"):
            write_all(scratch / "connector" / processor, {"cad-connector/cad-connector": processor.encode()})
            (scratch / "connector" / processor / "cad-connector" / "cad-connector").chmod(0o755)
        build = [sys.executable, FOLDER / "tools" / "build_macos_installer.py", "--stage-only"]
        inputs = ["--panels", scratch / "panels", "--tapir", self.tapir, "--connector", scratch / "connector"]
        subprocess.run([*build, "--out", self.built, *inputs], check=True)
        subprocess.run([*build, "--out", self.later, "--build", "1", *inputs], check=True)

    def _run(self, *command: str | Path, **more: str) -> int:
        env = {"PATH": f"{self.tools}:{os.environ['PATH']}", "LANG": "C", **more}
        ended = subprocess.run(
            command, check=False, env=env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT
        )
        self.log += ended.stdout
        self.reports_sent += ended.stdout.count(REPORT_ANNOUNCED)
        return ended.returncode

    def reports_landed(self, within_seconds: float = 15) -> None:
        waited = 0.0
        while self._reports_received() < self.reports_sent and waited < within_seconds:
            time.sleep(0.05)
            waited += 0.05

    def _reports_received(self) -> int:
        log = self.tools / "curl.log"
        return len(log.read_text().splitlines()) if log.exists() else 0

    def install(self, built: Path | None = None, **more: str) -> int:
        stage = (built or self.built) / "stage"
        scripts = stage / "scripts"
        if code := self._run(scripts / "preinstall", "x.pkg", "/", self.root, **more):
            return code
        shutil.copytree(stage / "payload", self.root / SUPPORT, dirs_exist_ok=True)
        return self._run(scripts / "postinstall", "x.pkg", "/", self.root, **more)

    def install_unattended(self) -> int:
        return self.install(COMMAND_LINE_INSTALL="1")

    def installs_unattended(self) -> bool:
        return False

    def uninstall(self) -> int:
        return self._run(self.root / SUPPORT / "uninstall.sh")

    def start(self, program: Path) -> None:
        (self.tools / "running").write_text(str(program))

    def stop(self) -> None:
        (self.tools / "running").unlink()

    def write(self, path: Path, contents: str) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(contents, encoding="utf-8")

    def remove(self, path: Path) -> None:
        subprocess.run(["rm", "-rf", path], check=True)

    def program(self, target: Path) -> None:
        self.write(target, "")


class RealMachine:
    """This Mac, with the finished package."""

    root = Path("/")

    def __init__(self, scratch: Path, package: Path, older: Path, tapir: Path):
        self.package, self.older, self.tapir, self.scratch, self.log = package, older, tapir, scratch, ""
        self.running: subprocess.Popen | None = None

    def _run(self, *command: str | Path) -> int:
        ended = subprocess.run(
            ["sudo", *command], check=False, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=900
        )
        self.log += ended.stdout
        return ended.returncode

    def install(self, package: Path | None = None) -> int:
        code = self._run("installer", "-verboseR", "-pkg", package or self.package, "-target", "/")
        self._run("tail", "-n", "80", "/var/log/install.log")
        return code

    def install_unattended(self) -> int:
        return self.install()

    def installs_unattended(self) -> bool:
        """`installer -pkg` from a shell is how IT deploys: the record says nobody was asked."""
        return True

    def uninstall(self) -> int:
        return self._run(self.root / SUPPORT / "uninstall.sh")

    def start(self, program: Path) -> None:
        self.running = subprocess.Popen([program])

    def stop(self) -> None:
        self.running.kill()
        self.running.wait()

    def write(self, path: Path, contents: str) -> None:
        source = self.scratch / "written"
        source.write_text(contents, encoding="utf-8")
        self._run("mkdir", "-p", path.parent)
        self._run("cp", source, path)

    def remove(self, path: Path) -> None:
        self._run("rm", "-rf", path)

    def program(self, target: Path) -> None:
        source, built = self.scratch / "waiting.c", self.scratch / "waiting"
        source.write_text(WAITING_PROGRAM)
        subprocess.run(["cc", source, "-o", built], check=True)
        self._run("mkdir", "-p", target.parent)
        self._run("cp", built, target)
