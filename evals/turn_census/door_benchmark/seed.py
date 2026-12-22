from __future__ import annotations

import argparse
import itertools
import json
import os
import subprocess
import time
from pathlib import Path
from typing import Any

import httpx
import yaml
from papers import pdf

HERE = Path(__file__).resolve().parent
STACK = HERE.parents[2] / "scripts" / "local-stack" / "local-stack.sh"
PEOPLE = ("anna", "bert")
READ_PATIENCE_SECONDS = 1500
SEEDED = "seeded.json"

Office = dict[str, Any]


def identity(prefix: str, tag: str) -> str:
    return f"{prefix}_{('01' + tag).ljust(26, '0')}"


def user_id(person: str) -> str:
    return identity("user", f"LOCAL{person.upper()}")


def office_id() -> str:
    return identity("org", "LOCALOFFICE")


class App:
    def __init__(self, origin: str, person: str) -> None:
        sealed = subprocess.run([str(STACK), "session", person], check=True, capture_output=True, text=True)
        self.http = httpx.Client(
            base_url=origin,
            cookies={"wos-session": sealed.stdout.strip().splitlines()[-1].removeprefix("wos-session=")},
            headers={"origin": origin},
            timeout=120,
            trust_env=False,
        )

    def send(self, method: str, path: str, **payload: Any) -> Any:
        while True:
            answer = self.http.request(method, path, **payload)
            if answer.status_code != httpx.codes.TOO_MANY_REQUESTS:
                break
            time.sleep(int(answer.headers.get("retry-after", "5")))
        if answer.is_error:
            raise SystemExit(f"{method} {path}: {answer.status_code} {answer.text[:400]}")
        return answer.json() if answer.content else None

    def get(self, path: str, **query: Any) -> Any:
        return self.send("GET", path, params={name: value for name, value in query.items() if value is not None})

    def post(self, path: str, body: dict[str, Any]) -> Any:
        return self.send("POST", path, json=body)


def load_office() -> Office:
    return yaml.safe_load((HERE / "office.yaml").read_text(encoding="utf-8"))


def confirmed(value: Any) -> dict[str, Any]:
    return {"value": value, "confidence": "confirmed", "source": "user_confirmed", "updatedAt": "2026-02-02T08:00:00Z"}


def add_projects(app: App, office: Office) -> dict[str, Any]:
    seeded: dict[str, Any] = {}
    for key, project in office["projects"].items():
        created = app.post("/api/projects", project["create"])
        identifier = created["id"]
        path = f"/api/projects/{identifier}"
        profile = app.get(f"{path}/profile")["profile"]
        facts = {"site_address": project["create"]["address"], **project["facts"]}
        profile["facts"].update({name: confirmed(value) for name, value in facts.items()})
        profile["assumptions"] = {name: value for name, value in profile["assumptions"].items() if name not in facts}
        app.send("PUT", f"{path}/profile", json=profile)
        folders = {name: app.post(f"{path}/folders", {"name": name})["folder"]["id"] for name in project["folders"]}
        seeded[key] = {"id": identifier, "folders": folders}
    return seeded


def upload(app: App, project: dict[str, Any], folder: str, name: str, content: bytes) -> str:
    form = {"scope": "project", "projectId": project["id"], "folderId": project["folders"][folder]}
    kind = "application/pdf" if name.endswith(".pdf") else "text/plain"
    answer = app.send("POST", "/api/documents/upload", data=form, files={"file": (name, content, kind)})
    return answer["documentId"]


def add_documents(app: App, office: Office, projects: dict[str, Any]) -> dict[str, str]:
    documents = {
        key: upload(app, projects[paper["project"]], paper["folder"], paper["file"], pdf(paper["pages"]))
        for key, paper in office["documents"].items()
    }
    sheets = office["room_sheets"]
    for number in room_numbers(sheets):
        name = sheets["file"].format(number=number)
        text = sheets["text"].format(number=number)
        documents[f"room_{number:02d}"] = upload(
            app, projects[sheets["project"]], sheets["folder"], name, text.encode()
        )
    return documents


def room_numbers(sheets: dict[str, Any]) -> list[int]:
    return [number for number in range(sheets["first"], sheets["last"] + 1) if number not in sheets["missing"]]


def wait_until_read(app: App, documents: dict[str, str]) -> None:
    waiting = dict(documents)
    deadline = time.monotonic() + READ_PATIENCE_SECONDS
    while waiting:
        for key, identifier in list(waiting.items()):
            status = app.get(f"/api/documents/{identifier}/status")["status"]
            if status == "failed":
                raise SystemExit(f"{key} could not be read")
            if status == "completed":
                waiting.pop(key)
        if time.monotonic() > deadline:
            raise SystemExit(f"not read in time: {', '.join(sorted(waiting))}")
        time.sleep(5)


def mark(app: App, document: str, *, index: int = 0, page: int = 1, **content: Any) -> str:
    place = {"page": page, "shape": "point", "x": 0.1 + (index % 9) * 0.09, "y": 0.3 + (index // 9 % 12) * 0.05}
    return app.post(f"/api/documents/{document}/annotations", {**place, **content})["annotation"]["id"]


def add_inbox(apps: dict[str, App], office: Office, documents: dict[str, str]) -> None:
    plan = office["inbox"]
    assigned = {"assigneeUserId": user_id(plan["to"])}
    app, document = apps[plan["by"]], documents[plan["document"]]
    mark(app, document, **plan["oldest"], **assigned)
    for index, (place, title) in enumerate(itertools.product(plan["places"], plan["titles"]), start=1):
        mark(
            app, document, index=index, title=f"{title} {place}", body=f"{title} im Bereich {place} prüfen.", **assigned
        )


def snag_plan(plan: dict[str, Any]) -> list[dict[str, Any]]:
    import datetime as dt

    first = dt.date.fromisoformat(plan["first_due"])
    names = [f"{title} {place}" for title, place in itertools.product(plan["titles"], plan["places"])]
    groups = [
        ("bert", False, plan["open_for_bert"] - 1),
        ("bert", True, plan["resolved_for_bert"]),
        ("anna", False, plan["open_for_anna"]),
    ]
    snags = [{**plan["earliest"], "to": "bert", "resolved": False}]
    for index, (person, resolved) in enumerate(
        itertools.chain.from_iterable([(person, resolved)] * count for person, resolved, count in groups)
    ):
        name = names[index % len(names)] + (" (Nachtrag)" if index >= len(names) else "")
        due = (first + dt.timedelta(days=index % 60)).isoformat()
        snags.append(
            {
                "title": name,
                "body": f"{name}, aufgenommen bei der Begehung.",
                "due": due,
                "to": person,
                "resolved": resolved,
            }
        )
    return snags


def add_snags(apps: dict[str, App], office: Office, documents: dict[str, str]) -> None:
    plan = office["snags"]
    app, document = apps[plan["by"]], documents[plan["document"]]
    for index, snag in enumerate(snag_plan(plan)):
        created = mark(
            app,
            document,
            index=index,
            title=snag["title"],
            body=snag["body"],
            dueOn=snag["due"],
            assigneeUserId=user_id(snag["to"]),
        )
        if snag["resolved"]:
            app.send("PATCH", f"/api/documents/{document}/annotations/{created}", json={"status": "resolved"})


def add_single_issues(apps: dict[str, App], office: Office, documents: dict[str, str]) -> dict[str, str]:
    smoke, lift = office["smoke_issue"], office["lift_question"]
    smoke_id = mark(
        apps[smoke["by"]],
        documents[smoke["document"]],
        page=smoke["page"],
        title=smoke["title"],
        body=smoke["body"],
        dueOn=smoke["due"],
        assigneeUserId=user_id(smoke["to"]),
    )
    document = documents[lift["document"]]
    lift_id = mark(apps[lift["by"]], document, index=100, title=lift["title"], body=lift["body"])
    mentions = [{"targetId": user_id("anna"), "display": "Anna Erste"}]
    apps[lift["by"]].post(
        f"/api/documents/{document}/annotations/{lift_id}/replies", {"body": lift["reply"], "mentions": mentions}
    )
    return {"smoke_issue": smoke_id, "lift_question": lift_id}


def seed(origin: str, target: Path) -> None:
    office = load_office()
    apps = {person: App(origin, person) for person in PEOPLE}
    projects = add_projects(apps["anna"], office)
    documents = add_documents(apps["anna"], office, projects)
    wait_until_read(apps["anna"], documents)
    add_inbox(apps, office, documents)
    issues = add_single_issues(apps, office, documents)
    add_snags(apps, office, documents)
    apps["anna"].post("/api/search", {"text": "Protokoll"})
    note = office["private_note"]
    apps[note["of"]].post("/api/user/memory", {"kind": note["kind"], "content": note["content"]})
    target.write_text(
        json.dumps({"projects": projects, "documents": documents, "issues": issues}, indent=1), encoding="utf-8"
    )


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Fill the test office of the door benchmark through the app's own routes."
    )
    parser.add_argument("--origin", default=f"http://localhost:{os.environ.get('LOCAL_STACK_UI_PORT', '3400')}")
    args = parser.parse_args()
    target = Path(os.environ["LOCAL_STACK_DIR"]) / SEEDED
    if target.exists():
        raise SystemExit(f"already seeded ({target}); office.sh wipe starts over")
    seed(args.origin, target)


if __name__ == "__main__":
    main()
