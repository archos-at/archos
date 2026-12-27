"""Fills the local office with a project somebody has worked in, through the app's own API."""

from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

import httpx

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "packages/knowledge-layer/testing"))

from knowledge_layer_testing.pdf_fixtures import PdfLine  # noqa: E402
from knowledge_layer_testing.pdf_fixtures import build_pdf  # noqa: E402

READ_WITHIN_S = 120
ANSWERED_WITHIN_S = 180
PROJECT = "Wohnhaus Lindengasse"
UNFINISHED = f"{PROJECT} (unvollständig)"
OTHER_PROJECTS: list[dict[str, Any]] = [
    {"name": "Schulzubau Meidling", "description": "Vier Klassen und ein Turnsaal, Vorentwurf"},
    {
        "name": "Dachausbau Neubaugasse",
        "closing": {"outcome": "completed", "startedOn": "2024-03", "endedOn": "2026-05"},
    },
]
FOLDERS = ["01 Einreichung", "02 Ausführungsplanung", "03 Gutachten", "04 Fotos"]
SHEETS = {
    "EG_Grundriss_Index_B.pdf": FOLDERS[1],
    "EG_Elektro.pdf": FOLDERS[1],
    "TWP_Durchbrueche_EG.pdf": FOLDERS[1],
    "Baustelle_2026-12-03.jpg": FOLDERS[3],
}
NEXT_INDEX = "EG_Grundriss_Index_C.pdf"
MODEL = REPO / "packages/ifc-spatial-py/tests/fixtures/house-with-rooms.ifc"
FIRE_CONCEPT = [
    ("Brandschutzkonzept", ["Das Gebäude hat drei Geschosse und ein Stiegenhaus.", "Gebäudeklasse 3."]),
    ("Wände", ["Die Stiegenhauswand trennt zwei Brandabschnitte.", "Ausführung in REI 60, Türen EI2 30-C."]),
]
OFFICE_STANDARD = [("Bürostandard Stiegenhaus", ["Handlauf auf 90 cm, beidseitig.", "Steigung höchstens 18 cm."])]
MINUTES = """## Anwesend

- Bauherrschaft, Architektur, Tragwerksplanung

## Offene Punkte

| Punkt | Wer | Bis |
|---|---|---|
| Durchbruch Bad verschieben | Tragwerksplanung | 15.01. |
| Fluchttür Stiegenhaus klären | Architektur | 20.01. |

- [ ] Index C an alle verteilen
- [x] Fotos der Baustelle ablegen
"""
NOTES = [
    {"kind": "decision", "content": "Die Bauherrschaft hat am 3. Dezember Holzfenster freigegeben."},
    {"kind": "constraint", "content": "Das Dach darf den Bestand um höchstens 1,20 m überragen."},
]


def paper(pages: list[tuple[str, list[str]]]) -> bytes:
    def lines(title: str, texts: list[str]) -> list[PdfLine]:
        return [("B", 18, title), *(("R", 11, text) for text in texts)]

    return build_pdf([lines(*page) for page in pages])


class Office:
    def __init__(self, origin: str, cookie: str) -> None:
        headers = {"cookie": f"wos-session={cookie}", "origin": origin}
        self.http = httpx.Client(base_url=origin, headers=headers, timeout=60, trust_env=False)

    def call(self, method: str, route: str, **request: Any) -> Any:
        response = self.http.request(method, route, **request)
        if response.is_error:
            raise RuntimeError(f"{method} {route} answered {response.status_code}: {response.text[:300]}")
        return response.json()

    def upload(self, name: str, content: bytes, **fields: str) -> str:
        sent = self.call("POST", "/api/documents/upload", data=fields, files={"file": (name, content)})
        return sent["documentId"]

    def wait_until_read(self, documents: dict[str, str]) -> None:
        end = time.monotonic() + READ_WITHIN_S
        waiting = dict(documents)
        while waiting:
            for name, document in list(waiting.items()):
                status = self.call("GET", f"/api/documents/{document}/status")["status"]
                if status == "failed":
                    raise RuntimeError(f"{name} could not be read")
                if status == "completed":
                    del waiting[name]
            if waiting and time.monotonic() > end:
                raise RuntimeError(f"not read within {READ_WITHIN_S} s: {', '.join(waiting)} (see logs/files.log)")
            time.sleep(0.3)

    def answer(self, question: str, project: str) -> dict[str, Any]:
        end = time.monotonic() + ANSWERED_WITHIN_S
        asked = self.call(
            "POST", "/api/agent-asks", json={"question": question, "projectId": project, "waitSeconds": 0}
        )
        while asked["state"] in ("submitted", "working") and time.monotonic() < end:
            asked = self.call("GET", f"/api/agent-asks/{asked['id']}", params={"waitSeconds": 10})
        if asked["state"] != "completed":
            raise RuntimeError(
                f"the question in the chat is {asked['state']}: {asked['reason'] or 'see logs/chat.log'}"
            )
        return asked


def file_documents(office: Office, project: str) -> dict[str, str]:
    folder = office.call("POST", f"/api/projects/{project}/folders/ensure", json={"paths": FOLDERS})["folderIdByPath"]

    def put(name: str, content: bytes, into: str, **more: str) -> str:
        return office.upload(name, content, scope="project", projectId=project, folderId=folder[into], **more)

    documents = {
        MODEL.name: put(MODEL.name, MODEL.read_bytes(), FOLDERS[0]),
        "Brandschutzkonzept.pdf": put("Brandschutzkonzept.pdf", paper(FIRE_CONCEPT), FOLDERS[2]),
    }
    with tempfile.TemporaryDirectory() as sheets:
        generator = REPO / "tests/fixtures/drawing_sheets/generate_fixture.py"
        subprocess.run([sys.executable, str(generator), sheets], check=True, stdout=subprocess.DEVNULL)
        for name, into in SHEETS.items():
            documents[name] = put(name, (Path(sheets) / name).read_bytes(), into)
        older = documents["EG_Grundriss_Index_B.pdf"]
        office.wait_until_read({"EG_Grundriss_Index_B.pdf": older})
        documents[NEXT_INDEX] = put(NEXT_INDEX, (Path(sheets) / NEXT_INDEX).read_bytes(), FOLDERS[1], revisionOf=older)
    return documents


def work_in(office: Office, project: str) -> dict[str, Any]:
    documents = file_documents(office, project)
    page = {"scope": "project", "projectId": project, "title": "Protokoll Baubesprechung 14", "markdown": MINUTES}
    office.call("POST", "/api/pages", json=page)
    for note in NOTES:
        office.call("POST", f"/api/projects/{project}/memory", json=note)
    question = "Welche Durchbrüche fehlen im Tragwerksplan?"
    asked = office.answer(question, project)
    weekly = {"name": "Wochenbericht", "prompt": "Fasse die Woche im Projekt zusammen", "scheduleCron": "0 9 * * 1"}
    weekly["scheduleTimezone"] = "Europe/Vienna"
    office.call("POST", f"/api/projects/{project}/tasks", json=weekly)
    office.wait_until_read(documents)
    people = office.call("GET", "/api/organization/members")["members"]
    return {
        "conversationId": asked["conversationId"],
        "messageId": asked["answer"]["messageId"],
        "body": "Durchbruch im Bad mit der Tragwerksplanung klären",
        "assigneeUserId": next(person["id"] for person in people if person["name"].startswith("Clara")),
        "dueOn": "2027-01-15",
    }


def main() -> None:
    origin = os.environ["LOCAL_STACK_UI_ORIGIN"]
    office = Office(origin, os.environ["LOCAL_STACK_COOKIE"])
    known = {project["name"]: project["id"] for project in office.call("GET", "/api/projects")}
    if PROJECT in known:
        print(known[PROJECT])
        return
    if UNFINISHED in known:
        office.call("DELETE", f"/api/projects/{known[UNFINISHED]}", json={"confirmName": UNFINISHED})
    office.upload("Bürostandard Stiegenhaus.pdf", paper(OFFICE_STANDARD), scope="office_shelf", onConflict="replace")
    for project in OTHER_PROJECTS:
        if project["name"] not in known:
            office.call("POST", "/api/projects", json={"setup": "self", **project})
    site = {"address": "Lindengasse 12, 1070 Wien", "country": "at", "federalState": "wien"}
    made = office.call("POST", "/api/projects", json={"name": UNFINISHED, "setup": "self", **site})["id"]
    open_point = work_in(office, made)
    office.call("PATCH", f"/api/projects/{made}", json={"name": PROJECT})
    # The assignee's inbox keeps the name the project has at this moment.
    office.call("POST", f"/api/projects/{made}/issues", json=open_point)
    print(made)


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, httpx.HTTPError) as error:
        raise SystemExit(f"sample: FAILED: {error}") from None
