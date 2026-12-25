import asyncio
import base64
import binascii
import hashlib
import json
import logging
import shutil
import ssl
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path, PurePosixPath

import httpx
import truststore

from cad_connector.connector_archive import Unpackable, folder_in_archive, this_processor, unpack_connector
from cad_connector.download import DownloadFailed, download, may_fetch
from cad_connector.install_record import installed_addon
from cad_connector.machine_files import data_folder, place_of
from cad_connector.machine_offer import MachineOffer, hand_over, installer_outcomes, offer_from
from cad_connector.machine_outcomes import InstallerOutcome
from cad_connector.machine_policy import MachinePolicy, machine_policy
from cad_connector.product import CONNECTOR_VERSION
from cad_connector.release import Artifact, Keys, Manifest, NotGenuine, is_later, pinned_keys, verified
from cad_connector.staged_versions import StagedVersions
from cad_connector.update_outbox import UpdateOutbox
from cad_connector.wire import ConnectorReason, MachineUpdates, Update
from cad_connector.workspace import platform_name

log = logging.getLogger(__name__)
NEWER_EXIT_CODE = 75
ARCHIVE = "connector.zip"
POLICY_SECONDS = 300.0
PAUSE_AFTER_FAILURE = timedelta(hours=1)
DOWNLOAD_SECONDS = httpx.Timeout(30.0, read=120.0)


class RestartForNewer(Exception):
    pass


def _already_quiet() -> asyncio.Event:
    quiet = asyncio.Event()
    quiet.set()
    return quiet


@dataclass(frozen=True)
class Offer:
    manifest: Manifest
    archive: Artifact
    address: str


@dataclass
class SelfUpdate:
    """Takes a newer connector the workspace offers, as the office's IT allows, and asks to be started anew."""

    origin: str
    pipe: int | None
    calls_running: Callable[[], bool] = lambda: False
    quiet: asyncio.Event = field(default_factory=_already_quiet)
    tell: Callable[[], None] = lambda: None
    version: str = CONNECTOR_VERSION
    versions: StagedVersions = field(default_factory=StagedVersions)
    outbox: UpdateOutbox = field(default_factory=lambda: UpdateOutbox(data_folder() / "updates.json"))
    keys: Keys = field(default_factory=pinned_keys)
    policy_read: Callable[[], MachinePolicy] = machine_policy
    addon_read: Callable[[], str | None] = installed_addon
    hand_to_computer: Callable[[MachineOffer | None, MachinePolicy], bool] = hand_over
    computer_outcomes: Callable[[], list[InstallerOutcome]] = installer_outcomes
    started_at: float = field(default_factory=time.time)
    offer: Update | None = None
    news: asyncio.Event = field(default_factory=asyncio.Event)
    paused_until: dict[str, datetime] = field(default_factory=dict)
    _policy: tuple[float, MachinePolicy] | None = None
    _addon: tuple[float, str | None] | None = None

    def policy(self) -> MachinePolicy:
        if self._policy is None or time.monotonic() - self._policy[0] > POLICY_SECONDS:
            self._policy = (time.monotonic(), self.policy_read())
        return self._policy[1]

    def addon_version(self) -> str | None:
        if self._addon is None or time.monotonic() - self._addon[0] > POLICY_SECONDS:
            self._addon = (time.monotonic(), self.addon_read())
        return self._addon[1]

    def machine_updates(self) -> MachineUpdates:
        return self.policy().updates

    def offered(self, update: Update | None) -> None:
        self.offer = update
        self.news.set()

    async def run(self) -> None:
        running = self.versions.running_folder()
        await asyncio.to_thread(self._look_back, running)
        self._tell_what_happened()
        context = truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        headers = {"User-Agent": f"cad-connector/{self.version}"}
        async with httpx.AsyncClient(verify=context, timeout=DOWNLOAD_SECONDS, headers=headers) as client:
            while True:
                await self.news.wait()
                self.news.clear()
                try:
                    leaving = await self._consider(client, self.offer, running)
                except (OSError, ValueError) as error:
                    log.error("The update was not taken: %s at %s", type(error).__name__, place_of(error))
                    continue
                finally:
                    self._tell_what_happened()
                if leaving:
                    await self._until_quiet()
                    raise RestartForNewer

    async def _consider(self, client: httpx.AsyncClient, update: Update | None, running: Path | None) -> bool:
        await asyncio.to_thread(self._offer_to_the_computers_updater, update)
        if update is None:
            return False
        if await asyncio.to_thread(self._honour_withdrawn, update.withdrawn, running):
            return True
        offer = self._offer_of(update)
        if offer is not None:
            await self._stage(client, offer, running)
        return self._newer_waits()

    def _offer_to_the_computers_updater(self, update: Update | None) -> None:
        offer = None
        if update is not None:
            release = update.release.model_dump(by_alias=True) if update.release else None
            offer = offer_from(release, update.installer, update.withdrawn)
        self.hand_to_computer(offer, self.policy())
        for one in self.computer_outcomes():
            self.outbox.add(one.version, "installer", one.outcome, one.reason, at=one.at)

    def _look_back(self, running: Path | None) -> None:
        if running is not None:
            self.outbox.add(self.version, "connector", "started")
        for mark in self.versions.bad_marks():
            if not mark.told and mark.reason in ("no_status", "exits"):
                self.outbox.add(mark.version, "connector", "rolled_back", mark.reason)
                self.versions.mark_told(mark)
        self.versions.prune(self.version, running)

    def _honour_withdrawn(self, withdrawn: list[str], running: Path | None) -> bool:
        """A withdrawn version is never started again; this one, if it is one, goes back to the installed connector."""
        staged = {one.version for one in self.versions.healthy()}
        for version in staged & set(withdrawn):
            self.versions.mark_bad(version, "withdrawn")
        if running is None or self.version not in withdrawn:
            return False
        self.outbox.add(self.version, "connector", "withdrawn")
        self.versions.remove_up_to(self.version, running)
        return True

    def _offer_of(self, update: Update) -> Offer | None:
        policy = self.policy()
        if self.pipe is None or policy.updates != "automatic" or update.release is None or update.connector is None:
            return None
        try:
            manifest = verified(update.release, self.keys)
        except NotGenuine as error:
            self._failed(_claimed_version(update), error.reason)
            return None
        version = manifest.version
        if version in update.withdrawn or self.versions.is_bad(version) or self._is_staged(version):
            return None
        now = datetime.now(UTC)
        if now < self.paused_until.get(version, datetime.min.replace(tzinfo=UTC)):
            return None
        archive = manifest.artifact("connector", platform_name())
        refusal = self._refusal(manifest, archive, update.connector)
        if refusal is not None or archive is None:
            self._failed(version, refusal or "no_archive")
            return None
        if policy.holds_back(manifest.published_at, now):
            return None
        return Offer(manifest, archive, update.connector)

    def _refusal(self, manifest: Manifest, archive: Artifact | None, address: str) -> ConnectorReason | None:
        if not is_later(manifest.version, self.version):
            return "not_later"
        if manifest.addon_pipe != self.pipe:
            return "pipe"
        if archive is None:
            return "no_archive"
        if not may_fetch(address, self.origin):
            return "download"
        return None

    async def _stage(self, client: httpx.AsyncClient, offer: Offer, running: Path | None) -> None:
        version = offer.manifest.version
        partial = await asyncio.to_thread(self.versions.partial_for, version)
        archive = partial / ARCHIVE
        log.info("Connector %s is on offer; it is fetched.", version)
        try:
            await download(
                client, offer.address, self.origin, archive, offer.archive.bytes, self._until_quiet, self.calls_running
            )
            if await asyncio.to_thread(_sha256_of, archive) != offer.archive.sha256:
                raise DownloadFailed("sha256", "The download is not the file the release names.")
            build = int(version.split(".")[-1])
            folder = folder_in_archive(platform_name(), this_processor())
            await asyncio.to_thread(_unpack_fresh, archive, partial, folder, build)
            sha256, pipe = offer.archive.sha256, offer.manifest.addon_pipe
            await asyncio.to_thread(self.versions.finish, partial, version, sha256, pipe)
        except (DownloadFailed, Unpackable) as error:
            reason: ConnectorReason = error.reason if isinstance(error, DownloadFailed) else "unpack"
            log.warning("Connector %s was not staged: %s", version, error)
            if reason != "download":
                await asyncio.to_thread(shutil.rmtree, partial, True)
            self._failed(version, reason)
            return
        self.outbox.add(version, "connector", "staged")
        await asyncio.to_thread(self.versions.prune, self.version, running)

    def _tell_what_happened(self) -> None:
        if self.outbox.pending():
            self.tell()

    def _newer_waits(self) -> bool:
        return self.pipe is not None and any(
            one.addon_pipe == self.pipe and is_later(one.version, self.version) and one.verified_at >= self.started_at
            for one in self.versions.healthy()
        )

    def _is_staged(self, version: str) -> bool:
        return any(one.version == version for one in self.versions.healthy())

    def _failed(self, version: str, reason: ConnectorReason) -> None:
        self.paused_until[version] = datetime.now(UTC) + PAUSE_AFTER_FAILURE
        self.outbox.add(version, "connector", "failed", reason)

    async def _until_quiet(self) -> None:
        await self.quiet.wait()


def _claimed_version(update: Update) -> str:
    """The version a release that is not genuine says it is, only to name it; never trusted beyond that."""
    try:
        said = json.loads(base64.b64decode(update.release.payload, validate=True)).get("version")
    except (binascii.Error, ValueError, AttributeError):
        return "0"
    return said if isinstance(said, str) and _dotted(said) else "0"


def _dotted(text: str) -> bool:
    return 0 < len(text) <= 60 and all(part.isascii() and part.isdigit() for part in text.split("."))


def _sha256_of(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        while chunk := file.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def _unpack_fresh(archive: Path, partial: Path, folder: PurePosixPath, build: int) -> None:
    shutil.rmtree(partial / "cad-connector", ignore_errors=True)
    unpack_connector(archive, partial, folder, build)
    archive.unlink()
