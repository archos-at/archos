from __future__ import annotations

import base64
import hashlib
import hmac
import io
import json
import re
import time
import zipfile
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import openpyxl
import pytest
from agent_testing.code_run import run_report
from pydantic import BaseModel

from agent import project_context
from agent.cards.registry import CardRegistry
from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry
from agent.common import bff_http
from agent.tools.bim import model_query
from agent.tools.documents import draft_store
from agent.tools.documents import register as filing_tools
from agent.tools.documents.draft_store import DRAFT_ROOT
from agent.tools.documents.draft_store import draft_namespace
from agent.tools.execute import run
from agent.tools.workspace.client import ToolResult

pytestmark = pytest.mark.code_runner

RUNNER_DIR = Path(__file__).resolve().parents[5] / "apps" / "code-runner"
FIXTURES = Path(__file__).resolve().parent / "fixtures"
DEFAULT_DESIGN = Path(__file__).resolve().parents[5] / "apps" / "workspace" / "shared" / "document-design" / "default"

MEMO = FIXTURES / "memo.mjs"
AREA_SCHEDULE = FIXTURES / "area-schedule.mjs"
CHART = FIXTURES / "chart.mjs"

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
  const [handed] = (await readdir("/workspace/in")).filter((name) => name.startsWith("bim_model_query-"));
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


def _default_design() -> dict[str, Any]:
    files = []
    for path in sorted(DEFAULT_DESIGN.rglob("*")):
        if not path.is_file():
            continue
        body = path.read_bytes()
        if path.name == "manifest.json":
            body = json.dumps({**json.loads(body), "locale": "de"}).encode("utf-8")
        files.append(
            {"path": path.relative_to(DEFAULT_DESIGN).as_posix(), "base64": base64.b64encode(body).decode("ascii")}
        )
    return {"name": "brand default", "scope": "platform", "revision": "d" * 64, "files": files}


def _draft_cards(registry: CardRegistry) -> list[dict[str, Any]]:
    return [card for card in registry.snapshot() if card["type"] == "document_draft"]


async def test_office_files_made_in_a_run_land_in_the_drafts(
    runner_url: str, conversation: CardRegistry, monkeypatch: pytest.MonkeyPatch
) -> None:
    design = _default_design()
    monkeypatch.setattr(bff_http, "get_json", lambda path, **_: design)
    timings: dict[str, float] = {}
    reports: dict[str, str] = {}
    for name, script in (("memo", MEMO), ("area schedule", AREA_SCHEDULE), ("chart", CHART)):
        started = time.monotonic()
        reports[name] = await run_report(runner_url, _presenting(script), tools=_present_tool())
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
    assert 'w:ascii="General Sans"' in _zip_text(_bytes(memo), "word/styles.xml")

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
    rewrite = await run_report(runner_url, RENAME_A_ROOM)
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

    print("runner e2e timings (s):", {name: round(seconds, 2) for name, seconds in timings.items()})


async def test_a_thrown_error_comes_back_on_stderr_and_keeps_nothing(
    runner_url: str, conversation: CardRegistry
) -> None:
    report = await run_report(runner_url, THROWS)

    assert report.startswith("status: error")
    assert "Raum fehlt: Zimmer 3" in report
    assert "files written: none" in report
    store = await draft_store.get_draft_store()
    assert await store.asearch(draft_namespace(CONVERSATION)) == []


async def test_an_endless_loop_is_stopped_and_reported_as_a_timeout(
    runner_url: str, conversation: CardRegistry, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(run, "DEFAULT_TIMEOUT_S", 1)
    report = await run_report(runner_url, LOOPS)

    assert report.startswith("status: timeout"), report
    assert "did not stop at its time limit" in report
    assert "files written: none" in report

    after = await run_report(runner_url, "export default async function () { return 6 * 7; }")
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


async def _answer_of(result: dict[str, Any]) -> str:
    structured = {key: value for key, value in result.items() if key != "resolved"}
    arguments = {"name": "bim-model-query", "input": {"body": {"op": result["op"]}}}
    return await model_query.present(ToolResult(text="", structured=structured), arguments, {})


async def test_a_raumbuch_of_300_rooms_is_built_from_a_handed_over_model_result(
    runner_url: str, conversation: CardRegistry, monkeypatch: pytest.MonkeyPatch
) -> None:
    from decimal import Decimal

    result = _three_hundred_rooms()
    monkeypatch.setattr(model_query, "get_project_id_from_context", lambda: PROJECT)
    answer = await _answer_of(result)
    kept = re.search(
        r"Full result \(300 rooms, [^)]*\) at (/large_tool_results/bim_model_query-schedule-[0-9a-f]+\.json)", answer
    )
    assert kept is not None, answer
    path = kept.group(1)

    report = await run_report(runner_url, RAUMBUCH, data=[path])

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


class _QueryInput(BaseModel):
    body: dict[str, Any]


PER_STOREY = """
import tools from "agent-tools";

export default async function () {
  const overview = await tools.bim_model_query({ body: { op: "schedule" } });
  const storeys = overview.data.result.schedule.storeys.map((storey) => storey.storeyName);
  const again = await Promise.all(storeys.map(() => tools.bim_model_query({ body: { op: "schedule" } })));
  const small = overview.data.result.schedule.storeys
    .flatMap((storey) => storey.rooms.map((room) => ({ storey: storey.storeyName, room })))
    .filter(({ room }) => room.netFloorArea < 10).length;
  const perAnswer = again.map((answer) => answer.data.result.schedule.storeys.length).sort();
  return { storeys, calls: 1 + again.length, small, perAnswer, noRef: !overview.text.includes("Data for execute") };
}
"""


async def test_a_script_calls_the_model_query_itself_and_computes_on_each_answer(
    runner_url: str, conversation: CardRegistry, monkeypatch: pytest.MonkeyPatch
) -> None:
    from langchain_core.tools import StructuredTool

    result = _three_hundred_rooms()
    monkeypatch.setattr(model_query, "get_project_id_from_context", lambda: PROJECT)
    answered = iter(range(4))

    def answer(_call: int) -> dict[str, Any]:
        keep = 3 - next(answered)
        schedule = {**result["schedule"], "storeys": result["schedule"]["storeys"][: max(keep, 1)]}
        return {**result, "schedule": schedule}

    async def query(body: dict[str, Any]) -> str:
        return await _answer_of(answer(0))

    tool = StructuredTool.from_function(
        coroutine=query, name="bim_model_query", description="bim_model_query", args_schema=_QueryInput
    )

    report = await run_report(runner_url, PER_STOREY, tools={"bim_model_query": tool})

    assert report.startswith("status: ok"), report
    assert "tools called: 4 (bim_model_query ×4)" in report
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
    from agent.common.grounding_block import capturing_grounding_blocks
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
        with (
            capturing_grounding_blocks(),
            nested_calls.grounding(_Nested(GroundingMiddleware(), None, "call-1").ground),
        ):
            report = await run_report(runner_url, TWO_STATES, tools={"law_lookup": law_lookup})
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


THIN_FACE = RUNNER_DIR / "node_modules/@expo-google-fonts/hanken-grotesk/100Thin/HankenGrotesk_100Thin.ttf"

SET_IN_THE_MOUNTED_FACE = """
import { readFile, writeFile } from "node:fs/promises";
import { compile } from "typst";

export default async function () {
  const rules = await readFile("/workspace/design/README.md", "utf8");
  const pdf = await compile('#set text(font: "Hanken Grotesk", weight: 100)\\n' + rules);
  await writeFile("/workspace/Gestaltung.pdf", pdf);
}
"""


async def test_a_run_gets_the_design_system_and_typst_sets_text_in_its_face(
    runner_url: str, conversation: CardRegistry, monkeypatch: pytest.MonkeyPatch
) -> None:
    folder = {"README.md": b"Akzent nur auf dem Befund.", "fonts/HankenGrotesk-Thin.ttf": THIN_FACE.read_bytes()}
    files = [{"path": path, "base64": base64.b64encode(body).decode("ascii")} for path, body in folder.items()]
    answer = {"name": "fixture default", "scope": "platform", "revision": "c0ffee00" + "0" * 56, "files": files}
    monkeypatch.setattr(bff_http, "get_json", lambda path, **_: answer)

    report = await run_report(runner_url, SET_IN_THE_MOUNTED_FACE)

    assert report.startswith("status: ok"), report
    assert "design system in the run: fixture default (r c0ffee00) at /workspace/design/" in report
    pdf = _bytes(await _stored(f"{DRAFT_ROOT}Gestaltung.pdf")).decode("latin-1")
    assert re.findall(r"/FontName\s*/[A-Z]{6}\+(\S+)", pdf) == ["HankenGrotesk-Thin"]
