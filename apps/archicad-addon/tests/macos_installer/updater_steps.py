import hashlib
import json
import os
import plistlib
import shutil
import ssl
import subprocess
import sys
import time
import urllib.request
from datetime import UTC
from datetime import datetime
from datetime import timedelta
from pathlib import Path

HELPER = Path(__file__).resolve().parent.parent / "release_for_test.py"
KEY_ID = "ci-test-1"
PORT = 8443
NUDGE_SECONDS = 15
THROTTLE_SECONDS = 1


class UpdaterSteps:
    def __init__(self, scenario, keys: Path, scratch: Path) -> None:
        self.scenario, self.keys, self.scratch = scenario, keys, scratch / "updater"
        self.support = scenario.support
        self.outcomes = self.support / "updater" / "outcomes.jsonl"
        self.log = self.support / "updater" / "updater.log"
        self.offer_file = self.support / "offers" / f"{hashlib.sha256(str(os.getuid()).encode()).hexdigest()[:16]}.json"
        self.managed = Path("/Library/Managed Preferences") / f"{scenario.setting('package_id')}.plist"
        self.label = f"system/{scenario.setting('package_id')}.updater"

    def helper(self, *arguments: str | Path) -> None:
        subprocess.run([sys.executable, HELPER, *map(str, arguments)], check=True)

    def offer(self, version: str, more: tuple[str, ...] = (), key: Path | None = None) -> None:
        published = (datetime.now(UTC) - timedelta(days=1)).strftime("%Y-%m-%dT%H:%M:%SZ")
        given = ["--key", key or self.keys / "release.key", "--key-id", KEY_ID, "--version", version]
        given += [
            "--installer",
            self.scratch / "served" / "newer.pkg",
            "--system",
            "macos",
            "--published-at",
            published,
        ]
        given += ["--address", f"https://localhost:{PORT}/newer.pkg", "--out", self.scratch / "offer.json", *more]
        self.helper("offer", *given)
        draft = self.offer_file.with_name(self.offer_file.name + ".draft")
        shutil.copy(self.scratch / "offer.json", draft)
        draft.replace(self.offer_file)

    def outcomes_now(self) -> list[dict]:
        if not self.outcomes.exists():
            return []
        return [json.loads(line) for line in self.outcomes.read_text(encoding="utf-8").splitlines() if line.strip()]

    def last_outcome(self) -> dict:
        return (self.outcomes_now() or [{}])[-1]

    def said(self) -> str:
        return subprocess.run(["sudo", "cat", self.log], capture_output=True, text=True, check=False).stdout

    def answers(self, certificate: Path) -> bool:
        """The test server answers a client given its certificate; nobody else trusts it without a person on macOS."""
        context = ssl.create_default_context(cafile=certificate)
        for _ in range(50):
            try:
                asked = urllib.request.Request(f"https://localhost:{PORT}/newer.pkg", method="HEAD")
                with urllib.request.urlopen(asked, context=context, timeout=5):
                    return True
            except OSError:
                time.sleep(0.2)
        return False

    def leave_downloaded(self, package: Path) -> None:
        """Puts the release's installer where the updater keeps a finished download, so it takes it without one."""
        kept = self.support / "updater" / "downloads" / f"{hashlib.sha256(package.read_bytes()).hexdigest()}.pkg"
        subprocess.run(["sudo", "mkdir", "-p", "-m", "700", kept.parent], check=True)
        subprocess.run(["sudo", "cp", package, kept], check=True)

    def reload_without_launchd_throttle(self) -> None:
        daemon = self.scenario.daemon()
        said = plistlib.loads(daemon.read_bytes()) | {"ThrottleInterval": THROTTLE_SECONDS}
        changed = self.scratch / "daemon.plist"
        changed.write_bytes(plistlib.dumps(said))
        subprocess.run(["sudo", "cp", changed, daemon], check=True)
        subprocess.run(["sudo", "launchctl", "bootout", self.label], check=True)
        again = ["sudo", "launchctl", "bootstrap", "system", str(daemon)]
        for _ in range(50):
            if subprocess.run(again, check=False).returncode == 0:
                return
            time.sleep(0.2)
        subprocess.run(again, check=True)

    def run_until(self, done, what: str, minutes: float = 6) -> None:
        """Starts the daemon as launchd would on an offer, again past its throttle while nothing came of it."""
        until, started = time.monotonic() + minutes * 60, None
        while not done() and time.monotonic() < until:
            if started is None or time.monotonic() - started >= NUDGE_SECONDS:
                state = self.launchd()
                if started is not None and "state = running" not in state:
                    print(f"note: launchd had not started the updater for '{what}' in {NUDGE_SECONDS} s:\n{state}")
                subprocess.run(["sudo", "launchctl", "kickstart", self.label], check=False)
                started = time.monotonic()
            time.sleep(3)
        if not done():
            print(self.said()[-6000:])
            print(self.launchd(), self.launchd_said())
        self.scenario.check(done(), what)

    def launchd(self) -> str:
        asked = ["sudo", "launchctl", "print", self.label]
        printed = subprocess.run(asked, capture_output=True, text=True, check=False)
        return printed.stdout[:4000] + printed.stderr

    def launchd_said(self) -> str:
        asked = ["log", "show", "--last", "15m", "--style", "compact", "--predicate"]
        asked.append(f'process == "launchd" AND eventMessage CONTAINS "{self.label.removeprefix("system/")}"')
        try:
            return subprocess.run(asked, capture_output=True, text=True, check=False, timeout=180).stdout[-6000:]
        except subprocess.TimeoutExpired:
            return "launchd's log could not be read in time"

    def run(self, older: str, newer: str) -> None:
        self.scratch.mkdir(parents=True)
        (self.scratch / "served").mkdir()
        shutil.copy(self.scenario.machine.package, self.scratch / "served" / "newer.pkg")
        self.helper("certificate", "--out", self.scratch)
        certificate = self.scratch / "localhost.pem"
        server = subprocess.Popen(
            [sys.executable, HELPER, "serve", "--folder", self.scratch / "served", "--certificate", certificate]
            + ["--private-key", self.scratch / "localhost.key", "--port", str(PORT)]
        )
        try:
            self.scenario.check(self.answers(certificate), "the test server serves the newer build")
            daemon = subprocess.run(["sudo", "launchctl", "print", self.label], capture_output=True, check=False)
            self.scenario.check(daemon.returncode == 0, "the computer's updater is loaded as a LaunchDaemon")
            self.reload_without_launchd_throttle()
            self.refusals(older, newer)
            self.update(older, newer)
        finally:
            server.kill()
            self.offer_file.unlink(missing_ok=True)

    def refusals(self, older: str, newer: str) -> None:
        for setting in ("off", "notify"):
            self.scratch.joinpath("managed.plist").write_bytes(plistlib.dumps({"Updates": setting}))
            subprocess.run(["sudo", "mkdir", "-p", self.managed.parent], check=True)
            subprocess.run(["sudo", "cp", self.scratch / "managed.plist", self.managed], check=True)
            self.offer(newer)
            self.run_until(
                lambda: f"updates are {setting} here" in self.said(), f"with Updates={setting} nothing is installed"
            )
        stranger = self.scratch / "stranger"
        self.helper("key", "--out", stranger)
        self.offer(newer, key=stranger / "release.key")
        subprocess.run(["sudo", "rm", "-f", self.managed], check=True)
        self.run_until(
            lambda: "A release was refused: signature" in self.said(), "a release signed with another key is refused"
        )
        seen = self.said().count("no later release is offered")
        self.offer(older)
        self.run_until(
            lambda: self.said().count("no later release is offered") > seen, "the installed version is no update"
        )
        untrusted = f"{newer}.900"
        self.offer(untrusted)
        self.run_until(
            lambda: (self.last_outcome().get("version"), self.last_outcome().get("reason")) == (untrusted, "download"),
            "an installer from a server this Mac does not trust is not taken",
        )
        self.scenario.check(self.scenario.receipt() == older, "none of them was installed")

    def update(self, older: str, newer: str) -> None:
        program = self.scenario.first.parent / "Archicad 27.app" / "Contents" / "MacOS" / "Archicad"
        self.scenario.machine.start(program)
        self.leave_downloaded(self.scratch / "served" / "newer.pkg")
        self.offer(newer)
        last = self.last_outcome
        self.run_until(
            lambda: (last().get("version"), last().get("outcome")) == (newer, "staged"),
            "with Archicad open the release waits",
        )
        self.scenario.check(self.scenario.receipt() == older, "and nothing is installed")
        self.scenario.machine.stop()
        self.offer(newer)
        self.run_until(
            lambda: (last().get("version"), last().get("outcome")) == (newer, "installed"),
            "with Archicad closed it is installed",
            12,
        )
        self.scenario.check(self.scenario.receipt() == newer, f"the Mac's receipt names {newer}")
        self.scenario.check(not any((self.support / "updater").glob("downloads/*")), "and the package it ran is gone")
