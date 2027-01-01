import argparse
import json
import plistlib
import re
import stat
import subprocess
import sys
import tempfile
import threading
import time
import unicodedata
import zipfile
from pathlib import Path

from machines import FOLDER
from machines import SUPPORT
from machines import RealMachine
from machines import ScriptedMachine
from machines import bundle_files
from updater_steps import UpdaterSteps

TRANSLATED = "Расширения ArchiCAD"
DECOMPOSED = unicodedata.normalize("NFD", "애드온")
OWN_CONFIG = {"repositories": [{"displayName": "Büro"}], "localFolders": [], "onlineChecks": "daily"}
OUTCOME = json.loads((FOLDER.parent.parent / "contracts" / "cad-install-outcome.json").read_text(encoding="utf-8"))
IDENTITY = json.loads((FOLDER.parent.parent / "packages" / "brand" / "identity.json").read_text(encoding="utf-8"))
PACKAGE_ID = ".".join([*reversed(IDENTITY["domain"].split(".")), "workspace-panel"])
ADDRESS = "https://office.example.com"
KEPT_BACK = "Not reported, as the office's IT set telemetry"


def files_in(folder: Path) -> dict[str, bytes]:
    return {str(one.relative_to(folder)): one.read_bytes() for one in folder.rglob("*") if one.is_file()}


def version_in_name(package: Path) -> str:
    return re.fullmatch(r".*-(\d+(?:\.\d+)+)\.pkg", package.name).group(1)


class Scenario:
    def __init__(self, machine: ScriptedMachine | RealMachine):
        self.machine = machine
        self.archicads = machine.root / "Applications" / "GRAPHISOFT"
        self.support = machine.root / SUPPORT
        self.address = self.support / "workspace-address"

    def record(self) -> dict:
        return json.loads((self.support / "install-outcome.json").read_text(encoding="utf-8"))

    def recorded(self, outcome: str, action: str = "install") -> bool:
        record = self.record()
        at_second = re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", record["at"]) is not None
        an_id = re.fullmatch(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}", record["install"]) is not None
        ended = (record["action"], record["outcome"]) == (action, outcome)
        return list(record) == list(OUTCOME["fields"]) and ended and at_second and an_id

    def telemetry(self, level: str | None, person: str = "") -> None:
        place = self.machine.root / "Library" / "Managed Preferences" / person / f"{PACKAGE_ID}.plist"
        if level is None:
            self.machine.remove(place)
        else:
            self.machine.write(place, plistlib.dumps({"Telemetry": level}).decode())

    def check(self, holds: bool, what: str) -> None:
        if not holds:
            print(self.machine.log[-8000:])
            raise SystemExit(f"FAILED: {what}")
        print(f"ok: {what}")

    def new_archicad(self, version: int, add_ons: str, marker: str = "Files/readme.txt") -> Path:
        folder = self.archicads / f"Archicad {version}"
        self.machine.program(folder / f"Archicad {version}.app" / "Contents" / "MacOS" / "Archicad")
        self.machine.write(folder / add_ons / marker, "")
        return folder / add_ons

    def tapir(self, add_ons: Path, version: int) -> Path:
        return add_ons / "Tapir" / f"TapirAddOn_AC{version}_Mac.bundle"

    def is_released_tapir(self, add_ons: Path, version: int) -> bool:
        return files_in(add_ons / "Tapir") == self.released_tapir(version)

    def released_tapir(self, version: int) -> dict[str, bytes]:
        with zipfile.ZipFile(self.machine.tapir / f"TapirAddOn_AC{version}_Mac.zip") as archive:
            return {
                one.filename: archive.read(one)
                for one in archive.infolist()
                if not one.is_dir() and not one.filename.startswith("__MACOSX/")
            }

    def refusals(self) -> None:
        self.check(self.machine.install() != 0, "without Archicad nothing is installed")
        self.check(self.recorded("no_archicad"), "and the record says that no Archicad was found")
        self.check(
            self.record()["quiet"] is self.machine.installs_unattended(),
            "and whether a person ran it or it ran as IT deploys it",
        )
        too_old = self.new_archicad(24, "Add-Ons")
        self.check(self.machine.install() != 0, "beside an Archicad that is too old nothing is installed")
        self.check([one.name for one in too_old.iterdir()] == ["Files"], "and it is left alone")
        self.machine.remove(too_old.parent)
        self.first = self.new_archicad(27, "Add-Ons")
        self.second = self.new_archicad(29, "Erweiterungen", "Standard/XReadCfg.txt")
        self.third = self.new_archicad(30, TRANSLATED)
        self.fourth = self.new_archicad(28, DECOMPOSED)
        self.panel = self.first / "WorkspacePanel"
        for wrong in (
            "https://office.example.com/path",
            'https://a"b',
            "http://office.example.com",
            "https://a\nhttps://b",
        ):
            self.machine.write(self.address, wrong)
            self.check(self.machine.install() != 0, f"the address {wrong!r} is refused")
            self.check(self.recorded("bad_address"), "and the record says so")
        self.machine.write(self.address, "https://Office.example.com/\n")
        self.machine.start(self.first.parent / "Archicad 27.app" / "Contents" / "MacOS" / "Archicad")
        self.check(self.machine.install_unattended() != 0, "while Archicad runs nothing is installed")
        self.check(self.recorded("archicad_open"), "and the record says Archicad was open")
        self.check(self.record()["quiet"] is True, "and that nobody was asked")
        self.machine.stop()
        self.check(not self.panel.exists(), "and nothing was put in place")

    def installation(self) -> None:
        self.check(self.machine.install() == 0, "the installation succeeds")
        record, installed = self.record(), self.setting("package_version")
        self.check(self.recorded("done") and record["installed"] == record["version"] == installed, "and is recorded")
        self.installed = record["install"]
        for add_ons, version in ((self.first, 27), (self.second, 29), (self.third, 30), (self.fourth, 28)):
            program = f"WorkspacePanel/WorkspacePanel_AC{version}.bundle/Contents/MacOS/WorkspacePanel_AC{version}"
            self.check((add_ons / program).is_file(), f"the add-on for {version} is in {add_ons.name}")
            self.check(
                self.is_released_tapir(add_ons, version), f"Tapir for {version} is byte-identical to the release"
            )
        self.check(self.stored_address() == "https://office.example.com", "the workspace address is stored")
        self.check(not (self.support / "earlier-version").exists(), "and nothing of the update itself is left")
        self.updater_installed()

    def kept_for(self, home: Path) -> Path:
        """What the connector keeps for a person, with a newer version of itself."""
        product = home / "Library" / "Application Support" / self.setting("product_name").strip("'")
        staged = product / "Connector" / "versions" / "0.1.0.9" / "verified.json"
        staged.parent.mkdir(parents=True, exist_ok=True)
        staged.write_text("{}")
        return product / "Connector"

    def daemon(self) -> Path:
        return self.machine.root / "Library" / "LaunchDaemons" / f"{self.setting('package_id')}.updater.plist"

    def updater_installed(self) -> None:
        self.installed_daemon = self.daemon()
        said = plistlib.loads(self.installed_daemon.read_bytes())
        program = [str(self.support / "cad-connector" / "cad-connector"), "machine-update"]
        self.check(said["ProgramArguments"] == program, "a LaunchDaemon runs the connector as the computer's updater")
        self.check(said["WatchPaths"] == [str(self.support / "offers")], "whenever someone leaves it an offer")
        self.check((said["RunAtLoad"], said["StartInterval"]) == (True, 3600), "at start-up and every hour")
        modes = {name: stat.S_IMODE((self.support / name).stat().st_mode) for name in ("offers", "updater")}
        self.check(modes == {"offers": 0o1733, "updater": 0o755}, "anyone may leave an offer, nobody may read another")

    def stored_address(self) -> str:
        return json.loads((self.panel / "installation.json").read_text())["workspaceUrl"]

    def setting(self, name: str) -> str:
        lines = (self.support / "settings.sh").read_text(encoding="utf-8").splitlines()
        return next(line.split("=", 1)[1] for line in lines if line.startswith(f"{name}="))

    def update(self) -> None:
        self.machine.remove(self.address)
        changed = self.tapir(self.second, 29) / "Contents" / "MacOS" / "TapirAddOn_AC29_Mac"
        self.machine.write(changed, "updated since")
        self.check(self.machine.install() == 0, "installing again succeeds")
        self.check(self.stored_address() == "https://office.example.com", "and keeps the workspace address")
        self.check(changed.read_text() == "updated since", "and a Tapir changed since then")
        self.check(self.is_released_tapir(self.first, 27), "and has one unchanged Tapir where it was")
        self.check(self.record()["install"] == self.installed, "and stays the same installation")

    def removal(self) -> None:
        self.machine.start(self.first.parent / "Archicad 27.app" / "Contents" / "MacOS" / "Archicad")
        self.check(self.machine.uninstall() != 0, "while Archicad runs nothing is removed")
        self.check(self.recorded("archicad_open", "remove"), "and the record says why")
        self.check(self.record()["install"] == self.installed, "of the same installation")
        self.machine.stop()
        self.check(self.machine.uninstall() == 0, "the removal succeeds")
        self.check([one.name for one in self.first.iterdir()] == ["Files"], "nothing of the installation remains in 27")
        self.check(self.tapir(self.second, 29).exists(), "a Tapir changed since then stays")
        self.check(not (self.second / "WorkspacePanel").exists(), "and the add-on beside it is gone")
        self.check(not self.support.exists(), "the shared folder is gone")
        self.check(not self.installed_daemon.exists(), "and so is the computer's updater")

    def foreign_tapir(self) -> None:
        old = bundle_files("TapirAddOn_AC27_Mac", "27.0.0.3001")
        for name, contents in old.items():
            self.machine.write(self.first / "Tools" / name, contents.decode())
        self.check(self.machine.install_unattended() == 0, "beside an older Tapir the installation succeeds")
        self.check(not self.tapir(self.first, 27).exists(), "and adds no second Tapir")
        self.check("is not version 3" in self.reported(), "and says that the old one does not fit")
        self.check(self.recorded("unsuitable_tapir"), "and records it")
        self.check(self.record()["install"] != self.installed, "as a new installation, once the one before was removed")
        self.check(self.machine.uninstall() == 0, "the removal succeeds")
        self.check(files_in(self.first / "Tools") == old, "and leaves that Tapir as it was")
        self.renewed_tapir(old)

    def renewed_tapir(self, old: dict[str, bytes]) -> None:
        self.machine.write(self.support / "renew-tapir", "")
        released = self.released_tapir(27)
        folder = (self.first / "Tools").stat().st_ino
        for again in ("", " again"):
            self.check(self.machine.install_unattended() == 0, f"with leave to renew, it succeeds{again}")
            self.check(files_in(self.first / "Tools") == released, "and the older Tapir is the released one now")
            self.check(not self.tapir(self.first, 27).exists(), "and there is no second one")
        self.check(self.machine.uninstall() == 0, "the removal succeeds")
        self.check(files_in(self.first / "Tools") == old, "and puts the older Tapir back")
        self.check((self.first / "Tools").stat().st_ino == folder, "into the folder it was in, with its owner")

    def reported(self) -> str:
        return self.machine.log


class ScriptedScenario(Scenario):
    def run(self) -> None:
        self.telemetry("off")
        self.refusals()
        self.reports()
        asked = self.machine.tools / "osascript.log"
        texts = asked.read_text()
        self.check("wurde kein Archicad von 25 bis 30 gefunden" in texts, "a dialog gives the reason in German")
        asked.unlink()
        self.check(
            self.machine.install(COMMAND_LINE_INSTALL="1") == 0, "an installation from the command line succeeds"
        )
        self.check(self.last_said() == f"{KEPT_BACK} errors", "and with telemetry errors does not report it")
        self.telemetry(None)
        self.check("display alert" not in asked.read_text(), "and opens no dialog")
        self.check("set_tapir_online_checks.js" in asked.read_text(), "and sets Tapir's online checks")
        self.installation()
        connector = self.panel / "cad-connector" / "cad-connector"
        self.check(connector.read_text() == "arm64", "the connector for this processor is beside the add-on")
        self.update()
        self.broken_off_update()
        self.removal()
        self.foreign_tapir()
        self.waiting()
        self.tapir_of_a_person()
        self.later_build()

    def last_said(self) -> str:
        return re.findall(rf"^(Reporting to .*|{KEPT_BACK} .*)$", self.machine.log, re.MULTILINE)[-1]

    def report_of(self, **wanted: object) -> tuple[str, dict]:
        """The installer sends in the background, so this waits for the report it looks for."""
        log, waited = self.machine.tools / "curl.log", 0.0
        while waited < 15:
            calls = [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []
            for call in calls:
                report = json.loads(call[call.index("--data-binary") + 1])
                if all(report.get(key) == value for key, value in wanted.items()):
                    return call[-1], report
            time.sleep(0.05)
            waited += 0.05
        raise SystemExit(f"FAILED: no report with {wanted}")

    def reports(self) -> None:
        route = OUTCOME["report"]["route"].removeprefix("POST {workspace}")
        self.check("Reporting to" not in self.machine.log, "with telemetry off the installer sends nothing")
        self.check(self.last_said() == f"{KEPT_BACK} off", "and says why")
        self.telemetry(None)
        self.machine.remove(self.address)
        self.machine.start(self.first.parent / "Archicad 27.app" / "Contents" / "MacOS" / "Archicad")
        self.check(self.machine.install_unattended() != 0, "without a word from IT, a refused installation")
        address, report = self.report_of(outcome="archicad_open")
        record, built = self.record(), self.setting_built("default_workspace")
        self.check(address == built + route, "is reported to the workspace the package was built for")
        self.check(list(report) == list(OUTCOME["report"]["fields"]), "in the contract's fields, in its order")
        said = {"install": record["install"], "version": record["version"], "at": record["at"], "quiet": True}
        expected = {"system": "macos", "action": "install", "part": "preinstall", "outcome": "archicad_open"}
        found = {"reason": None, "archicad": [27, 28, 29, 30]}
        self.check(report == {"schema": 1, **said, **expected, **found}, "as the record has it, with every Archicad")
        self.telemetry("off", "somebody")
        self.check(
            self.machine.install_unattended() != 0 and self.last_said() == f"{KEPT_BACK} off", "the person's off holds"
        )
        self.telemetry("on")
        self.check(
            self.machine.install_unattended() != 0 and self.last_said().startswith("Reporting"),
            "unless the machine's says on",
        )
        self.telemetry(None, "somebody")
        self.machine.stop()
        self.machine.write(self.address, f"{ADDRESS}\n")
        self.telemetry("errors")
        (self.machine.tools / "ditto-fails").touch()
        self.check(self.machine.install() != 0 and self.recorded("failed"), "an installation that breaks off fails")
        address, report = self.report_of(outcome="failed")
        self.check(address == ADDRESS + route, "and with telemetry errors is reported to the address given")
        reason = re.fullmatch(r"postinstall:\d+", report["reason"] or "")
        self.check(report["part"] == "postinstall" and reason is not None, "with the script and its line, no more")
        (self.machine.tools / "ditto-fails").unlink()
        self.check(self.record()["installed"] is None, "and no version is said to be installed")
        self.check(self.machine.uninstall() == 0 and not self.support.exists(), "and what is there can be removed")
        self.machine.write(self.address, f"{ADDRESS}\n")

    def broken_off_update(self) -> None:
        before = self.setting("package_version")
        whole = {one: files_in(one) for one in (self.support / "cad-connector", self.panel)}
        (self.machine.tools / "ditto-fails").touch()
        self.check(self.machine.install(self.machine.later) != 0, "an update that breaks off fails")
        (self.machine.tools / "ditto-fails").unlink()
        self.check(self.recorded("failed") and self.record()["installed"] == before, "and records the version before")
        self.check(self.setting("package_version") == before, "which stays the installed one, so it is tried again")
        self.check({one: files_in(one) for one in whole} == whole, "with its connector and its add-on as they were")
        self.check(not (self.support / "unpacked").exists(), "and nothing half unpacked is left on the disk")

    def setting_built(self, name: str) -> str:
        lines = (self.machine.built / "stage" / "scripts" / "settings.sh").read_text(encoding="utf-8").splitlines()
        return next(line.split("=", 1)[1] for line in lines if line.startswith(f"{name}=")).strip("'")

    def removal(self) -> None:
        users = self.machine.root / "Users"
        own, another = self.kept_for(users / "somebody"), self.kept_for(users / "somebody-else")
        super().removal()
        self.check(not own.parent.exists(), "what the connector kept for the person at the screen is gone")
        self.check(another.exists(), "and what it kept for somebody else is theirs")
        address, report = self.report_of(action="remove", outcome="done")
        self.check((report["part"], report["install"]) == ("uninstall", self.installed), "the removal reports itself")
        self.check(address.startswith(ADDRESS), "to the office's address, read before the removal took it away")
        asked = (self.machine.tools / "sudo.log").read_text()
        ending = f"{self.support}/cad-connector/cad-connector disconnect --workspace https://office.example.com"
        self.check(ending in asked, "the connector first signs out the person at the screen, with the office's address")
        self.check("could not be ended here" in self.machine.log, "and the removal goes on where it cannot")

    def waiting(self) -> None:
        asked = self.machine.tools / "osascript.log"
        asked.unlink()
        program = self.first.parent / "Archicad 27.app" / "Contents" / "MacOS" / "Archicad"
        self.machine.start(program)
        closing = threading.Timer(1.5, self.machine.stop)
        closing.start()
        self.check(self.machine.install() == 0, "with Archicad open it waits, and goes on once it is closed")
        self.check(not closing.is_alive(), "and not before")
        self.check("Archicad ist noch offen" in asked.read_text(), "and says so in German")
        self.check(self.machine.uninstall() == 0, "the removal succeeds")
        self.machine.start(program)
        (self.machine.tools / "cancelled").touch()
        self.check(self.machine.install() != 0, "a person who cancels gets no installation")
        self.check(not self.panel.exists(), "and nothing was put in place")
        self.machine.stop()

    def tapir_of_a_person(self) -> None:
        name = "TapirAddOn_AC30_Mac"
        own = self.machine.root / "Users/somebody/Library/Application Support/Tapir/AC30"
        for file, contents in bundle_files(name, "3.1.0").items():
            self.machine.write(own / file, contents.decode())
        self.machine.log = ""
        self.check(self.machine.install() == 0, "beside a person's own Tapir the installation succeeds")
        self.check(not self.tapir(self.third, 30).exists(), "and adds no second Tapir")
        self.check(f"{name}.bundle\n" in self.machine.log and str(own) in self.machine.log, "and says which one stays")

    def later_build(self) -> None:
        this = self.setting("package_version")
        later = f"{this.rsplit('.', 1)[0]}.1"
        self.check(self.machine.install(self.machine.later) == 0, "a later build of the release installs over this one")
        self.check(self.setting("package_version") == later, "and is the version installed")
        asked = self.machine.tools / "osascript.log"
        asked.unlink(missing_ok=True)
        self.check(self.machine.install() != 0, "this earlier build over it changes nothing for a person at the screen")
        self.check(self.setting("package_version") == later, "so the later one stays")
        self.check("schon eine neuere Version" in asked.read_text(), "and says in German that a newer one is installed")
        self.check(self.recorded("newer_installed"), "and records that a newer one is there")
        self.check(self.machine.install(COMMAND_LINE_INSTALL="1") == 0, "from the command line it installs as asked")
        self.check(self.setting("package_version") == this, "and is the version installed then")
        self.check(self.machine.install() == 0, "the same build again installs at the screen")


class RealScenario(Scenario):
    config = Path.home() / "Documents" / "Tapir" / "config.json"
    release_keys: Path | None = None

    def installation(self) -> None:
        older, newer = version_in_name(self.machine.older), version_in_name(self.machine.package)
        self.check(self.machine.install(self.machine.older) == 0, f"an older build of this release, {older}, installs")
        self.check(self.receipt() == self.setting("package_version") == older, "and the Mac's receipt names it")
        if self.release_keys is not None:
            UpdaterSteps(self, self.release_keys, self.machine.scratch).run(older, newer)
        super().installation()
        self.check(self.receipt() == self.setting("package_version") == newer, f"the newer build {newer} replaces it")

    def receipt(self) -> str:
        said = subprocess.run(
            ["pkgutil", "--pkg-info", self.setting("package_id")], check=True, capture_output=True, text=True
        )
        return re.search(r"^version: (.+)$", said.stdout, re.MULTILINE).group(1)

    def run(self, with_connector: bool) -> None:
        for taken in (self.archicads, self.support, self.config):
            if taken.exists():
                raise SystemExit(f"Run this on a Mac without Archicad: {taken} exists")
        self.config.parent.mkdir(parents=True, exist_ok=True)
        self.config.write_text(json.dumps(OWN_CONFIG), encoding="utf-8")
        self.telemetry("off")
        self.refusals()
        self.check(f"{KEPT_BACK} off" in self.reported(), "with telemetry off it reports nothing")
        self.installation()
        self.check(self.settings() == {**OWN_CONFIG, "onlineChecks": "onRequest"}, "only Tapir's online checks change")
        placed = [self.panel, self.tapir(self.first, 27), self.support]
        self.check(
            {one.lstat().st_uid for folder in placed for one in folder.rglob("*")} == {0},
            "all of it belongs to the system",
        )
        if with_connector:
            connector = self.panel / "cad-connector" / "cad-connector"
            subprocess.run([sys.executable, FOLDER / "tools" / "check_connector.py", connector], check=True)
            self.check(True, "the installed connector starts and stops as the add-on does it")
            reported = subprocess.run([connector, "--version"], check=True, capture_output=True, text=True).stdout
            self.check(reported.strip() == self.setting("package_version"), "and reports the version of its package")
        self.update()
        kept = self.kept_for(Path.home())
        self.removal()
        self.check(not kept.exists(), "what the connector kept for the person at the screen is gone")
        self.check(self.settings() == OWN_CONFIG, "and Tapir's online checks are as before")
        self.foreign_tapir()
        self.config.unlink()
        script = FOLDER / "installer" / "macos" / "set_tapir_online_checks.js"
        subprocess.run(["osascript", "-l", "JavaScript", script], check=True)
        written = self.settings()
        self.check(
            written["onlineChecks"] == "onRequest" and len(written["repositories"]) == 1,
            "without Tapir settings its defaults are written",
        )
        subprocess.run(["osascript", "-l", "JavaScript", script, "restore"], check=True)
        self.check(not self.config.exists(), "and taken away again")
        self.machine.remove(self.archicads)
        self.telemetry(None)

    def settings(self) -> dict:
        return json.loads(self.config.read_text(encoding="utf-8"))

    def reported(self) -> str:
        return Path("/var/log/install.log").read_text(encoding="utf-8", errors="replace")


def main() -> None:
    parser = argparse.ArgumentParser(description="Installs, updates and removes beside a stand-in Archicad.")
    parser.add_argument("--package", type=Path, help="the finished package, for this Mac instead of a stand-in disk")
    parser.add_argument("--older-package", type=Path, help="an older build of the same release, installed first")
    parser.add_argument("--tapir", type=Path)
    parser.add_argument("--with-connector", action="store_true")
    parser.add_argument("--release-keys", type=Path, help="the key the older package also trusts, for its updater")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as folder:
        if args.package:
            machine = RealMachine(Path(folder), args.package, args.older_package, args.tapir)
            scenario = RealScenario(machine)
            scenario.release_keys = args.release_keys
            scenario.run(args.with_connector)
        else:
            scripted = ScriptedMachine(Path(folder))
            ScriptedScenario(scripted).run()
            scripted.reports_landed()
    print("installer: passed")


if __name__ == "__main__":
    main()
