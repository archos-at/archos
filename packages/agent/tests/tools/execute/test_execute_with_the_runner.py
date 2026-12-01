from __future__ import annotations

import base64
import hashlib
import hmac
import io
import json
import os
import re
import shutil
import subprocess
import threading
import time
import zipfile
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx
import openpyxl
import pytest

from agent import project_context
from agent.cards.registry import CardRegistry
from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry
from agent.common import bff_http
from agent.tools.bim import register as ifc_query
from agent.tools.documents import draft_store
from agent.tools.documents import register as filing_tools
from agent.tools.documents.draft_store import DRAFT_ROOT
from agent.tools.documents.draft_store import draft_namespace
from agent.tools.execute.run import execute

pytestmark = pytest.mark.code_runner

REPO = Path(__file__).resolve().parents[5]
RUNNER_DIR = REPO / "apps" / "code-runner"
OFFICE = REPO / "packages" / "agent" / "src" / "agent" / "skills" / "builtin" / "office"

MEMO = OFFICE / "office-word" / "examples" / "1-memo.mjs"
AREA_SCHEDULE = OFFICE / "office-excel" / "examples" / "1-area-schedule.mjs"
CHART = OFFICE / "office-pdf-charts" / "examples" / "4-chart.mjs"

DOCX = f"{DRAFT_ROOT}Aktenvermerk.docx"
XLSX = f"{DRAFT_ROOT}Flaechenaufstellung.xlsx"
SVG = f"{DRAFT_ROOT}Kostenentwicklung.svg"

CONVERSATION = "conv-runner-e2e"
PROJECT = "3f8b0d2e-0000-4000-8000-0000000000e2"
SECRET = "runner-e2e-secret"  # noqa: S105 - test fixture value  # pragma: allowlist secret

RENAME_A_ROOM = """
import { readFile, writeFile } from "node:fs/promises";
import ExcelJS from "exceljs";

export default async function () {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await readFile("/workspace/Flaechenaufstellung.xlsx"));
  workbook.getWorksheet("Flächen").getCell("B4").value = "Zimmer 2";
  await writeFile("/workspace/Flaechenaufstellung.xlsx", new Uint8Array(await workbook.xlsx.writeBuffer()));
  return { renamed: "Zimmer 2" };
}
"""

THROWS = 'export default async function () { throw new Error("Raum fehlt: Zimmer 3"); }'

LOOPS = "export default async function () { for (;;) {} }"

RAUMBUCH = """
import { readdir, readFile, writeFile } from "node:fs/promises";
import ExcelJS from "exceljs";

export default async function () {
  const [handed] = (await readdir("/workspace/in")).filter((name) => name.startsWith("ifc_query-"));
  const data = JSON.parse(await readFile(`/workspace/in/${handed}`, "utf8"));
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Raumbuch");
  sheet.addRow(["Geschoss", "Raum", "GlobalId", "Fläche"]);
  const cents = {};
  let total = 0;
  for (const storey of data.result.schedule.storeys) {
    for (const room of storey.rooms) {
      sheet.addRow([storey.storeyName, room.name, room.globalId, room.netFloorArea]);
      const c = Math.round(room.netFloorArea * 100);
      cents[storey.storeyName] = (cents[storey.storeyName] ?? 0) + c;
      total += c;
    }
  }
  const last = sheet.rowCount;
  sheet.addRow(["", "Summe", "", { formula: `SUM(D2:D${last})`, result: total / 100 }]);
  await writeFile("/workspace/Raumbuch.xlsx", new Uint8Array(await workbook.xlsx.writeBuffer()));
  const perStorey = Object.fromEntries(Object.entries(cents).map(([name, c]) => [name, c / 100]));
  return { rooms: last - 1, total: total / 100, perStorey };
}
"""


def _missing_toolchain() -> str | None:
    if shutil.which("node") is None:
        return "node is not on the PATH"
    if not (RUNNER_DIR / "node_modules" / "workerd").is_dir():
        return "the code runner's toolchain is not installed (task runner:install)"
    if not (RUNNER_DIR / "dist" / "worker.js").is_file():
        return "the code runner is not built (task runner:build)"
    return None


def _envelope() -> tuple[str, str]:
    raw = json.dumps(
        {
            "organizationId": "org_e2e",
            "userId": "user_e2e",
            "projectId": PROJECT,
            "conversationId": CONVERSATION,
            "issuedAt": 1_757_500_000_000,
        }
    )
    header = base64.urlsafe_b64encode(raw.encode("utf-8")).decode("ascii").rstrip("=")
    signature = hmac.new(SECRET.encode("utf-8"), raw.encode("utf-8"), hashlib.sha256).hexdigest()
    return header, signature


ENVELOPE_HEADER, ENVELOPE_SIG = _envelope()


class _Context:
    def __init__(self) -> None:
        self.metadata = type(
            "M",
            (),
            {
                "headers": {
                    project_context.PROJECT_ID_HEADER: PROJECT,
                    project_context.REQUEST_CONTEXT_ENVELOPE_HEADER: ENVELOPE_HEADER,
                    project_context.REQUEST_CONTEXT_ENVELOPE_SIG_HEADER: ENVELOPE_SIG,
                }
            },
        )()
        self.conversation_id = CONVERSATION


def _wait_for_port(process: subprocess.Popen[str]) -> int:
    assert process.stdout is not None
    line = process.stdout.readline()
    if not line:
        raise RuntimeError(f"the code runner exited before listening (code {process.wait()})")
    threading.Thread(target=process.stdout.read, daemon=True).start()
    return int(json.loads(line)["port"])


def _wait_healthy(url: str) -> None:
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        try:
            if httpx.get(f"{url}/health", timeout=2).status_code == 200:
                return
        except httpx.HTTPError:
            pass
        time.sleep(0.1)
    raise RuntimeError("the code runner did not become healthy in 30 s")


@pytest.fixture(scope="module")
def runner_url(tmp_path_factory: pytest.TempPathFactory) -> Iterator[str]:
    missing = _missing_toolchain()
    if missing:
        pytest.skip(missing)
    env = {
        **os.environ,
        "PORT": "0",
        "HOST": "127.0.0.1",
        "CODE_RUNNER_SLOTS": "2",
        "CODE_RUNNER_STORAGE_DIR": str(tmp_path_factory.mktemp("code-runner-do")),
    }
    process = subprocess.Popen(  # noqa: S603 - fixed argv, the repository's own server
        ["node", "bin/server.mjs"],  # noqa: S607 - node from the PATH, as task runner:serve runs it
        cwd=RUNNER_DIR,
        env=env,
        stdout=subprocess.PIPE,
        text=True,
    )
    try:
        url = f"http://127.0.0.1:{_wait_for_port(process)}"
        _wait_healthy(url)
        yield url
    finally:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()


@pytest.fixture
def conversation(monkeypatch: pytest.MonkeyPatch) -> Iterator[CardRegistry]:
    from nat.plugin_api import Context

    monkeypatch.setenv("CHECKPOINT_DB", "")
    monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
    monkeypatch.setattr(Context, "get", staticmethod(_Context))
    draft_store.reset_draft_stores()
    registry = CardRegistry()
    token = set_card_registry(registry)
    yield registry
    reset_card_registry(token)
    draft_store.reset_draft_stores()


async def _stored(path: str) -> dict[str, Any]:
    store = await draft_store.get_draft_store()
    item = await store.aget(draft_namespace(CONVERSATION), path)
    assert item is not None, f"{path} is not in the draft store"
    return item.value


def _bytes(value: dict[str, Any]) -> bytes:
    return draft_store.stored_bytes(value)


def _zip_text(data: bytes, member: str) -> str:
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        assert "[Content_Types].xml" in archive.namelist()
        return archive.read(member).decode("utf-8")


def _sheet(data: bytes) -> list[tuple[Any, ...]]:
    workbook = openpyxl.load_workbook(io.BytesIO(data))
    assert workbook.sheetnames == ["Flächen"]
    return list(workbook["Flächen"].iter_rows(values_only=True))


def _bff(posted: list[tuple[dict[str, Any], dict[str, str]]]) -> Any:
    def post_json(path: str, body: Any, *, timeout: float, headers: dict[str, str] | None = None) -> Any:
        assert path == "/api/internal/document-versions"
        posted.append((body, dict(headers or {})))
        number = len(posted)
        return {
            "documentId": f"doc-{number}",
            "version": {"id": f"ver-{number}", "documentId": f"doc-{number}", "state": "draft", "contentHash": "h"},
        }

    return post_json


def _presenting(script: Path) -> str:
    code = script.read_text(encoding="utf-8").replace("export default async function ()", "async function make()", 1)
    return (
        'import tools from "agent-tools";\n'
        f"{code}\n"
        "export default async function () {\n"
        "  const made = await make();\n"
        "  await tools.present_draft({ path: made.file });\n"
        "  return made;\n"
        "}\n"
    )


def _present_tool() -> dict[str, Any]:
    from langchain_core.tools import StructuredTool

    tool = StructuredTool.from_function(
        coroutine=filing_tools.run_present_draft, name="present_draft", description="present_draft"
    )
    return {"present_draft": tool}


def _draft_cards(registry: CardRegistry) -> list[dict[str, Any]]:
    return [card for card in registry.snapshot() if card["type"] == "document_draft"]


async def test_office_files_made_by_the_skills_land_in_the_drafts_and_file_into_the_project(
    runner_url: str, conversation: CardRegistry, monkeypatch: pytest.MonkeyPatch
) -> None:
    timings: dict[str, float] = {}
    reports: dict[str, str] = {}
    for name, script in (("memo", MEMO), ("area schedule", AREA_SCHEDULE), ("chart", CHART)):
        started = time.monotonic()
        reports[name] = await execute(runner_url, _presenting(script), tools=_present_tool())
        timings[name] = time.monotonic() - started

    for name, report in reports.items():
        assert report.startswith("status: ok"), f"{name}: {report}"
        assert "present_draft: Shown to the person" in report, f"{name}: {report}"
    assert DOCX in reports["memo"]
    assert '"total": 58.45' in reports["memo"]
    assert XLSX in reports["area schedule"]
    assert SVG in reports["chart"]

    memo = await _stored(DOCX)
    assert memo["encoding"] == "base64"
    assert memo[draft_store.VERSION_KEY] == 1
    document = _zip_text(_bytes(memo), "word/document.xml")
    for text in ("Aktenvermerk", "Küche", "Zimmer 1", "58,45", "Nächste Schritte"):
        assert text in document
    assert "Musterstraße 12" in _zip_text(_bytes(memo), "word/header1.xml")

    schedule = await _stored(XLSX)
    assert schedule["encoding"] == "base64"
    assert schedule[draft_store.VERSION_KEY] == 1
    worksheet = _zip_text(_bytes(schedule), "xl/worksheets/sheet1.xml")
    assert "<f>SUM(C2:C4)</f>" in worksheet
    assert "<v>58.45</v>" in worksheet
    rows = _sheet(_bytes(schedule))
    assert rows[0] == ("Geschoss", "Raum", "Fläche")
    assert rows[1:4] == [("EG", "Wohnen", 32.4), ("EG", "Küche", 11.2), ("OG", "Zimmer 1", 14.85)]
    assert rows[4][1:] == ("Summe", "=SUM(C2:C4)")

    chart = await _stored(SVG)
    assert chart["encoding"] == "utf-8"
    assert chart["content"].lstrip().startswith("<svg")
    assert "Kostenberechnung" in chart["content"]

    assert {card["path"] for card in _draft_cards(conversation)} == {DOCX, XLSX, SVG}

    started = time.monotonic()
    rewrite = await execute(runner_url, RENAME_A_ROOM)
    timings["rewrite"] = time.monotonic() - started
    assert rewrite.startswith("status: ok"), rewrite
    assert f"files written: {XLSX} (" in rewrite
    assert DOCX not in rewrite
    rewritten = await _stored(XLSX)
    assert rewritten[draft_store.VERSION_KEY] == 2
    assert rewritten["created_at"] == schedule["created_at"]
    assert _sheet(_bytes(rewritten))[3] == ("OG", "Zimmer 2", 14.85)
    assert (await _stored(DOCX))[draft_store.VERSION_KEY] == 1
    assert {card["path"]: card["version"] for card in _draft_cards(conversation)} == {DOCX: 1, XLSX: 2, SVG: 1}

    posted: list[tuple[dict[str, Any], dict[str, str]]] = []
    monkeypatch.setattr(bff_http, "post_json", _bff(posted))
    kinds = {
        DOCX: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        XLSX: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        SVG: "image/svg+xml",
    }
    for path in kinds:
        answer = await filing_tools.run_file_draft(path)
        assert answer.startswith("Filed in the project"), answer

    for (payload, headers), (path, kind) in zip(posted, kinds.items(), strict=True):
        assert payload["op"] == "create_file"
        assert payload["projectId"] == PROJECT
        assert payload["filename"] == path.rsplit("/", 1)[-1]
        assert payload["contentType"] == kind
        assert base64.b64decode(payload["contentBase64"]) == _bytes(await _stored(path))
        assert headers == bff_http.SignedEnvelope(header=ENVELOPE_HEADER, signature=ENVELOPE_SIG).headers()
    assert _sheet(base64.b64decode(posted[1][0]["contentBase64"]))[3][1] == "Zimmer 2"

    print("runner e2e timings (s):", {name: round(seconds, 2) for name, seconds in timings.items()})


async def test_a_thrown_error_comes_back_on_stderr_and_keeps_nothing(
    runner_url: str, conversation: CardRegistry
) -> None:
    report = await execute(runner_url, THROWS)

    assert report.startswith("status: error")
    assert "Raum fehlt: Zimmer 3" in report
    assert "files written: none" in report
    store = await draft_store.get_draft_store()
    assert await store.asearch(draft_namespace(CONVERSATION)) == []


async def test_an_endless_loop_is_stopped_and_reported_as_a_timeout(
    runner_url: str, conversation: CardRegistry
) -> None:
    started = time.monotonic()
    report = await execute(runner_url, LOOPS, timeout_seconds=1)
    elapsed = time.monotonic() - started

    assert report.startswith("status: timeout"), report
    assert "did not stop at its time limit" in report
    assert "files written: none" in report
    assert elapsed < 30

    after = await execute(runner_url, "export default async function () { return 6 * 7; }")
    assert after.startswith("status: ok")
    assert "value: 42" in after


def _three_hundred_rooms() -> dict[str, Any]:
    storeys = [
        {
            "storeyName": name,
            "rooms": [
                {"globalId": f"2O2Fr$t4X7Zf8NOew3F{index:03d}", "name": f"{name}.{index:03d}", "netFloorArea": area}
                for index in range(100)
                for area in [round(8 + ((index * 37 + level * 11) % 400) / 100 + index / 7, 2)]
            ],
        }
        for level, name in enumerate(("EG", "OG1", "OG2"))
    ]
    return {"resolved": True, "op": "schedule", "model": {"filename": "Wohnbau.ifc"}, "schedule": {"storeys": storeys}}


async def test_a_raumbuch_of_300_rooms_is_built_from_a_handed_over_model_result(
    runner_url: str, conversation: CardRegistry, monkeypatch: pytest.MonkeyPatch
) -> None:
    from decimal import Decimal

    result = _three_hundred_rooms()
    monkeypatch.setattr(ifc_query, "get_organization_id_from_context", lambda: "org_e2e")
    monkeypatch.setattr(ifc_query, "get_project_id_from_context", lambda: PROJECT)
    monkeypatch.setattr(ifc_query, "run_bim_query", lambda **_: result)
    answer = await ifc_query._query(ifc_query.IfcQueryInput(operation="schedule"), 25)
    kept = re.search(
        r"Full result \(300 rooms, [^)]*\) at (/large_tool_results/ifc_query-schedule-[0-9a-f]+\.json)", answer
    )
    assert kept is not None, answer
    path = kept.group(1)

    report = await execute(runner_url, RAUMBUCH, data=[path])

    assert report.startswith("status: ok"), report
    assert f"data read: {path} at /workspace/in/{path.rsplit('/', 1)[1]}" in report
    rooms = [(storey["storeyName"], room) for storey in result["schedule"]["storeys"] for room in storey["rooms"]]
    total = sum(Decimal(str(room["netFloorArea"])) for _, room in rooms)
    per_storey = {
        name: float(sum(Decimal(str(room["netFloorArea"])) for storey, room in rooms if storey == name))
        for name in ("EG", "OG1", "OG2")
    }
    value = json.loads(report.split("value: ", 1)[1].splitlines()[0])
    assert value == {"rooms": 300, "total": float(total), "perStorey": per_storey}

    workbook = openpyxl.load_workbook(io.BytesIO(_bytes(await _stored(f"{DRAFT_ROOT}Raumbuch.xlsx"))))
    sheet = list(workbook["Raumbuch"].iter_rows(values_only=True))
    assert len(sheet) == 302
    assert [(row[0], row[1], row[2], row[3]) for row in sheet[1:301]] == [
        (storey, room["name"], room["globalId"], room["netFloorArea"]) for storey, room in rooms
    ]
    assert sheet[301][1:] == ("Summe", "", "=SUM(D2:D301)")
    assert sum(Decimal(str(row[3])) for row in sheet[1:301]) == total
    assert _draft_cards(conversation) == [], "a file the run kept but never presented showed a card"


PER_STOREY = """
import tools from "agent-tools";

export default async function () {
  const overview = await tools.ifc_query({ operation: "schedule" });
  const storeys = overview.data.result.schedule.storeys.map((storey) => storey.storeyName);
  const again = await Promise.all(storeys.map(() => tools.ifc_query({ operation: "schedule" })));
  const small = overview.data.result.schedule.storeys
    .flatMap((storey) => storey.rooms.map((room) => ({ storey: storey.storeyName, room })))
    .filter(({ room }) => room.netFloorArea < 10).length;
  const perAnswer = again.map((answer) => answer.data.result.schedule.storeys.length).sort();
  return { storeys, calls: 1 + again.length, small, perAnswer, noRef: !overview.text.includes("Data for execute") };
}
"""


async def test_a_script_calls_ifc_query_itself_and_computes_on_each_answer(
    runner_url: str, conversation: CardRegistry, monkeypatch: pytest.MonkeyPatch
) -> None:
    from langchain_core.tools import StructuredTool

    result = _three_hundred_rooms()
    monkeypatch.setattr(ifc_query, "get_organization_id_from_context", lambda: "org_e2e")
    monkeypatch.setattr(ifc_query, "get_project_id_from_context", lambda: PROJECT)
    answered = iter(range(4))

    def run_bim_query(**_: Any) -> dict[str, Any]:
        keep = 3 - next(answered)
        schedule = {**result["schedule"], "storeys": result["schedule"]["storeys"][: max(keep, 1)]}
        return {**result, "schedule": schedule}

    monkeypatch.setattr(ifc_query, "run_bim_query", run_bim_query)

    async def query(**kwargs: Any) -> str:
        return await ifc_query._query(ifc_query.IfcQueryInput(**kwargs), 25)

    tool = StructuredTool.from_function(
        coroutine=query, name="ifc_query", description="ifc_query", args_schema=ifc_query.IfcQueryInput
    )

    report = await execute(runner_url, PER_STOREY, tools={"ifc_query": tool})

    assert report.startswith("status: ok"), report
    assert "tools called: 4 (ifc_query ×4)" in report
    value = json.loads(report.split("value: ", 1)[1].splitlines()[0])
    small = sum(1 for storey in result["schedule"]["storeys"] for room in storey["rooms"] if room["netFloorArea"] < 10)
    assert value == {
        "storeys": ["EG", "OG1", "OG2"],
        "calls": 4,
        "small": small,
        "perAnswer": [1, 1, 2],
        "noRef": True,
    }


TWO_STATES = """
import tools from "agent-tools";

export default async function () {
  const states = ["Wien", "Steiermark"];
  const answers = await Promise.all(
    states.map((jurisdiction) => tools.law_lookup({ question: "Fluchtweglänge", jurisdiction })),
  );
  let failed = null;
  try {
    await tools.law_lookup({ question: "Fluchtweglänge", jurisdiction: "Atlantis" });
  } catch (error) {
    failed = String(error.message);
  }
  console.log(`looked up ${states.length} states`);
  const metres = answers.map((answer) => Number(answer.text.match(/höchstens (\\d+) m/)[1]));
  return { states, metres, stricter: states[metres.indexOf(Math.min(...metres))], failed };
}
"""

STATE_LAWS = {
    "Wien": ("Bauordnung für Wien, § 106", "§ 106. Die Fluchtweglänge darf höchstens 40 m betragen."),
    "Steiermark": ("Steiermärkisches Baugesetz, § 30", "§ 30. Die Fluchtweglänge darf höchstens 35 m betragen."),
}


async def test_a_script_compares_two_states_and_both_passages_are_registered_to_cite(
    runner_url: str, conversation: CardRegistry
) -> None:
    from langchain_core.tools import tool

    from agent.citations.registry import SourceRegistry
    from agent.citations.session import reset_session_registry
    from agent.citations.session import set_session_registry
    from agent.common import nested_calls
    from agent.common.data_source_registry import populate_from_config
    from agent.common.data_source_registry import reset_registry
    from agent.common.grounding_block import GroundingBlock
    from agent.common.grounding_block import GroundingHit
    from agent.common.grounding_block import render_grounding_block
    from agent.core.deep.middleware.grounding import GroundingMiddleware
    from agent.core.deep.middleware.grounding import _Nested

    @tool(description="Look up a provision of building law.")
    def law_lookup(question: str, jurisdiction: str = "") -> str:
        if jurisdiction not in STATE_LAWS:
            raise ValueError(f"no building law for {jurisdiction}")
        key, body = STATE_LAWS[jurisdiction]
        work, locus = key.split(", ")
        hit = GroundingHit(
            citation_key=key,
            file_name=f"{work}.pdf",
            page=1,
            shelf="base",
            collection="ris/LrKons",
            doc_class=None,
            display_title=work,
            folder_path=None,
            clause=locus,
            score=1.0,
            content_type="text",
            provenance=None,
            stored_image_index=None,
            status_note=None,
            body=body,
        )
        return render_grounding_block(
            GroundingBlock(preamble="Found 1 result.", degraded_banner="", hits=(hit,), lanes=(), tool="law_lookup")
        )

    reset_registry()
    populate_from_config([{"id": "law", "name": "Recht", "description": "Law.", "tools": ["law_lookup"]}])
    registry = SourceRegistry()
    token = set_session_registry(registry)
    try:
        with nested_calls.grounding(_Nested(GroundingMiddleware(), None, "call-1").ground):
            report = await execute(runner_url, TWO_STATES, tools={"law_lookup": law_lookup})
    finally:
        reset_session_registry(token)
        reset_registry()

    assert report.startswith("status: ok"), report
    value = json.loads(report.split("value: ", 1)[1].splitlines()[0])
    assert value["metres"] == [40, 35] and value["stricter"] == "Steiermark"
    assert "no building law for Atlantis" in value["failed"]
    assert "stdout:\nlooked up 2 states" in report
    assert "- law_lookup: the tool failed: no building law for Atlantis" in report
    assert "sources this run registered: 2." in report
    assert sorted(source.citation_key for source in registry.all_sources()) == [
        "Bauordnung für Wien, § 106",
        "Steiermärkisches Baugesetz, § 30",
    ]
