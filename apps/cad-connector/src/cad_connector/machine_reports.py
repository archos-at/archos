import asyncio
import logging
import re
from dataclasses import dataclass
from typing import TYPE_CHECKING

from cad_connector.archicad_port import standing_back_until
from cad_connector.failures import computer_failures
from cad_connector.install_record import InstallsReported, last_install
from cad_connector.machine_policy import machine_policy
from cad_connector.product import CONNECTOR_VERSION
from cad_connector.wire import InstallRecord, ReportRequest, Telemetry
from cad_connector.workspace import Rejected, Unauthorized, Unreachable

if TYPE_CHECKING:
    from cad_connector.session import Session

log = logging.getLogger(__name__)
REPORT_SECONDS, CONNECTED_SECONDS, LANGUAGE_SECONDS = 61.0, 1.0, 5.0
LANGUAGE_CODE = re.compile(r"^[A-Z]{2,4}$")


def kept_installs(records: list[InstallRecord], telemetry: Telemetry) -> list[InstallRecord]:
    return [one for one in records if telemetry == "on" or one.outcome != "done"]


@dataclass
class Reporting:
    """What this computer tells the workspace of itself, on a route of its own: telemetry never costs the connection."""

    session: "Session"
    language: str | None = None
    facts_told: bool = False

    async def run(self) -> None:
        while True:
            try:
                await self.report_once()
            except Exception as error:
                log.warning("The report on this computer failed (%s).", type(error).__name__)
            await asyncio.sleep(REPORT_SECONDS if self.session.token else CONNECTED_SECONDS)

    async def report_once(self) -> bool:
        token, telemetry = self.session.token, machine_policy().telemetry
        if token is None or telemetry == "off":
            return False
        record = last_install()
        reported = InstallsReported(self.session.workspace.origin)
        installs = kept_installs(reported.unreported(record), telemetry)
        failures = computer_failures().waiting()
        if not installs and not failures and (self.facts_told or telemetry != "on"):
            return False
        report = ReportRequest(
            connector_version=CONNECTOR_VERSION,
            telemetry=telemetry,
            addon_version=record.installed if record else None,
            archicad_language=await self._language(),
            installs=installs,
            failures=failures,
        )
        try:
            await self.session.workspace.send_report(token, report)
        except (Unreachable, Rejected, Unauthorized) as error:
            log.info("The workspace did not take this computer's report (%s).", type(error).__name__)
            return False
        reported.reported(installs)
        computer_failures().sent(failures)
        self.facts_told = report.archicad_language is not None
        return True

    async def _language(self) -> str | None:
        for instance in list(self.session.watch.open_instances.by_port.values()):
            if self.language is not None:
                break
            try:
                with standing_back_until(self.session.watch.nobody_asks):
                    async with asyncio.timeout(LANGUAGE_SECONDS):
                        info = await instance.archicad.call("app_get_product_info")
            except Exception as error:
                log.info("Archicad did not say its language (%s).", type(error).__name__)
                continue
            code = info.get("languageCode")
            self.language = code if isinstance(code, str) and LANGUAGE_CODE.match(code) else None
        return self.language
