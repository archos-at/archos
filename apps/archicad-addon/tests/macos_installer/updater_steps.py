import hashlib
import json
import os
import plistlib
import shutil
import subprocess
import sys
import time
from datetime import UTC
from datetime import datetime
from datetime import timedelta
from pathlib import Path

HELPER = Path(__file__).resolve().parent.parent / "release_for_test.py"
KEY_ID = "ci-test-1"
PORT = 8443
TRUSTED = Path("/Library/Keychains/System.keychain")
TRUST_RIGHT = "com.apple.trust-settings.admin"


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

    def said(self) -> str:
        return subprocess.run(["sudo", "cat", self.log], capture_output=True, text=True, check=False).stdout

    def trust(self, certificate: Path) -> bytes:
        """Trusts the test server for the root daemon without the dialog a person sees; returns the right as it was."""
        right = ["sudo", "security", "authorizationdb"]
        kept = subprocess.run([*right, "read", TRUST_RIGHT], capture_output=True, check=True, timeout=60).stdout
        subprocess.run([*right, "write", TRUST_RIGHT, "allow"], check=True, timeout=60)
        added = ["sudo", "security", "add-trusted-cert", "-d", "-r", "trustRoot", "-k", TRUSTED, certificate]
        try:
            subprocess.run(added, check=True, timeout=120)
        except BaseException:
            self.distrust(certificate, kept)
            raise
        return kept

    def distrust(self, certificate: Path, kept: bytes) -> None:
        subprocess.run(["sudo", "security", "remove-trusted-cert", "-d", certificate], check=False, timeout=120)
        right = ["sudo", "security", "authorizationdb", "write", TRUST_RIGHT]
        subprocess.run(right, input=kept, check=True, timeout=60)

    def run_until(self, done, what: str, minutes: float = 6) -> None:
        """Starts the daemon as launchd would on an offer, and waits for what the run is to bring."""
        subprocess.run(["sudo", "launchctl", "kickstart", self.label], check=False)
        until = time.monotonic() + minutes * 60
        while not done() and time.monotonic() < until:
            time.sleep(3)
        if not done():
            print(self.said()[-6000:])
        self.scenario.check(done(), what)

    def run(self, older: str, newer: str) -> None:
        self.scratch.mkdir(parents=True)
        (self.scratch / "served").mkdir()
        shutil.copy(self.scenario.machine.package, self.scratch / "served" / "newer.pkg")
        self.helper("certificate", "--out", self.scratch)
        certificate = self.scratch / "localhost.pem"
        kept = self.trust(certificate)
        server = subprocess.Popen(
            [sys.executable, HELPER, "serve", "--folder", self.scratch / "served", "--certificate", certificate]
            + ["--private-key", self.scratch / "localhost.key", "--port", str(PORT)]
        )
        try:
            daemon = subprocess.run(["sudo", "launchctl", "print", self.label], capture_output=True, check=False)
            self.scenario.check(daemon.returncode == 0, "the computer's updater is loaded as a LaunchDaemon")
            self.refusals(older, newer)
            self.update(older, newer)
        finally:
            server.kill()
            self.offer_file.unlink(missing_ok=True)
            self.distrust(certificate, kept)

    def refusals(self, older: str, newer: str) -> None:
        self.offer(newer)
        for setting in ("off", "notify"):
            self.scratch.joinpath("managed.plist").write_bytes(plistlib.dumps({"Updates": setting}))
            subprocess.run(["sudo", "mkdir", "-p", self.managed.parent], check=True)
            subprocess.run(["sudo", "cp", self.scratch / "managed.plist", self.managed], check=True)
            self.run_until(
                lambda: f"updates are {setting} here" in self.said(), f"with Updates={setting} nothing is installed"
            )
        subprocess.run(["sudo", "rm", "-f", self.managed], check=True)
        stranger = self.scratch / "stranger"
        self.helper("key", "--out", stranger)
        self.offer(newer, key=stranger / "release.key")
        self.run_until(
            lambda: "A release was refused: signature" in self.said(), "a release signed with another key is refused"
        )
        self.offer(older)
        self.run_until(
            lambda: self.said().count("no later release is offered") >= 2, "the installed version is no update"
        )
        tampered = f"{newer}.900"
        self.offer(tampered, ("--sha256", "0" * 64))
        self.run_until(
            lambda: (
                self.outcomes_now()[-1:] == [{**self.outcomes_now()[-1], "version": tampered, "reason": "checksum"}]
            ),
            "an installer other than the release says is refused",
        )
        self.scenario.check(self.scenario.receipt() == older, "none of them was installed")

    def update(self, older: str, newer: str) -> None:
        program = self.scenario.first.parent / "Archicad 27.app" / "Contents" / "MacOS" / "Archicad"
        self.scenario.machine.start(program)
        self.offer(newer)
        last = lambda: self.outcomes_now()[-1] if self.outcomes_now() else {}  # noqa: E731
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
