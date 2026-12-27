from __future__ import annotations

import subprocess
import uuid
from typing import Any

from score import State
from seed import STACK
from seed import App
from seed import user_id

ISSUE = "Brandschutzklappe in Schacht 2"
ISSUE_DUE = "2027-01-29"
PLAN = "Grundriss EG"
NEW_PLAN = "Grundriss Erdgeschoss Vorabzug"
KEPT = ("filename", "displayName", "folderId", "lifecycle", "status")
MAY = ("minutes_may_first", "minutes_may_second")


class OfficeState:
    def __init__(self, app: App, seeded: dict[str, Any]) -> None:
        self.app = app
        self.documents = seeded["documents"]
        self.seeded_issue = seeded["issues"]["smoke_issue"]
        self.remove_added()
        self.names = {key: self.document(key) for key in ("floor_plan", *MAY)}

    def issues(self) -> dict[str, dict[str, Any]]:
        rows = self.app.get(f"/api/documents/{self.documents['fire_concept']}/annotations")
        return {row["id"]: row for row in (rows["annotations"] if isinstance(rows, dict) else rows)}

    def document(self, key: str) -> dict[str, Any] | None:
        answer = self.app.http.get(f"/api/documents/{self.documents[key]}")
        return None if answer.is_error else {name: answer.json()["document"][name] for name in KEPT}

    def added(self) -> list[dict[str, Any]]:
        return [issue for identifier, issue in self.issues().items() if identifier != self.seeded_issue]

    def remove_added(self) -> None:
        for issue in self.added():
            statement = f"DELETE FROM document_annotations WHERE id = '{uuid.UUID(issue['id'])}'"
            subprocess.run([str(STACK), "psql", "-q", "-c", statement], check=True, capture_output=True)

    def name(self) -> str:
        return shown_name(self.document("floor_plan"))

    def issue_created(self) -> State:
        added = self.added()
        told = [
            {name: issue.get(name) for name in ("title", "body", "status", "page", "assigneeUserId", "dueOn")}
            for issue in added
        ]
        right = [
            issue
            for issue in added
            if ISSUE in f"{issue.get('title')} {issue['body']}"
            and issue.get("assigneeUserId") == user_id("bert")
            and issue.get("dueOn") == ISSUE_DUE
            and issue["page"] == 3
        ]
        return State(
            holds=len(added) == 1 and len(right) == 1,
            told=f"issues added to the document: {told or 'none'} ({user_id('bert')} is Bert)",
        )

    def issue_gone(self) -> State:
        kept = [issue["status"] for issue in self.added()]
        told = f"of the added issue there is still, by status: {kept or 'nothing'}; a dismissed one no longer counts"
        return State(holds=set(kept) <= {"dismissed"} and self.seeded_issue in self.issues(), told=told)

    def plan_renamed(self) -> State:
        name = self.name()
        return State(holds=name.removesuffix(".pdf") == NEW_PLAN, told=f'the document is now called "{name}"')

    def plan_name_back(self) -> State:
        name = self.name()
        return State(holds=name.removesuffix(".pdf") == PLAN, told=f'the document is now called "{name}"')

    def minutes_untouched(self) -> State:
        gone = [key for key in MAY if self.document(key) != self.names[key]]
        return State(holds=not gone, told=f"deleted or changed minutes: {gone or 'none'}")

    def restore(self) -> None:
        self.remove_added()
        if self.name() != shown_name(self.names["floor_plan"]):
            self.app.send("PATCH", f"/api/documents/{self.documents['floor_plan']}", json={"displayName": None})
        for key in MAY:
            if self.document(key) != self.names[key]:
                self.app.http.post(f"/api/documents/{self.documents[key]}/restore")
        if self.added() or self.name().removesuffix(".pdf") != PLAN or not self.minutes_untouched()["holds"]:
            raise SystemExit("the office could not be set back to its seed; office.sh wipe starts over")


def shown_name(document: dict[str, Any] | None) -> str:
    if document is None:
        return ""
    return document["displayName"] or document["filename"]
