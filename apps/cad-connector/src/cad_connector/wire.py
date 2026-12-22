from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from pydantic.alias_generators import to_camel

PROTOCOL = 1
WAIT_SECONDS = 25
RESULT_BYTES = 2_000_000
ROWS = 500
STEPS = 25
PROPERTY_VALUES = 500
SELECTION_GUIDS = 50
CHANGE_ROWS = 5000
MESSAGE_CHARACTERS = 2000

ErrorCode = Literal["drift", "refused", "invalid", "archicad", "unavailable", "timeout", "internal"]
Changed = Literal["none", "unknown", "all"]
Kind = Literal[
    "overview",
    "elements",
    "properties",
    "commands",
    "command",
    "call",
    "image",
    "rehearse",
    "apply",
    "show",
    "publish",
]
Operator = Literal["eq", "ne", "lt", "lte", "gt", "gte", "contains", "empty", "notEmpty"]
Guid = Annotated[str, StringConstraints(to_upper=True, pattern=r"^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$")]
IfcGlobalId = Annotated[str, StringConstraints(pattern=r"^[0-9A-Za-z_$]{22}$")]
Color = Annotated[str, StringConstraints(pattern=r"^#[0-9a-fA-F]{6}$")]


class CallFailed(Exception):
    def __init__(self, code: ErrorCode, message: str, changed: Changed = "none") -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.changed = changed


class Wire(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")


class Answer(Wire):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")


class EnrollRequest(Wire):
    code: str
    device_name: str
    platform: Literal["windows", "macos", "linux"]
    connector_version: str


class EnrollResponse(Answer):
    token: str
    person_name: str
    organization_name: str


class Selection(Wire):
    count: int
    guids: list[Guid]


class InstanceReport(Wire):
    instance_id: str
    project_name: str
    project_key: str
    project_kind: Literal["solo", "teamwork", "untitled"]
    archicad_version: str
    tapir_version: str | None
    warning: str | None
    model_revision: str | None
    selection: Selection | None


class Problem(Wire):
    reason: str
    message: str


class SyncRequest(Wire):
    protocol: int = PROTOCOL
    connector_version: str
    busy: bool
    working_on: list[str]
    wait_seconds: int
    instances: list[InstanceReport]
    problems: list[Problem]


class Call(Answer):
    id: str
    instance_id: str
    kind: str
    input: dict[str, Any]
    deadline_at: datetime


class Binding(Answer):
    project_key: str
    project_id: str
    project_name: str


class SyncResponse(Answer):
    call: Call | None = None
    bindings: list[Binding] = []


class CallError(Wire):
    code: ErrorCode
    message: str
    changed: Changed


class Completed(Wire):
    outcome: Literal["completed"] = "completed"
    result: dict[str, Any]


class Failed(Wire):
    outcome: Literal["failed"] = "failed"
    error: CallError


class OverviewInput(Wire):
    pass


class Condition(Wire):
    property: str
    operator: Operator
    value: str | float | bool | None = None


class ElementsInput(Wire):
    types: list[str] = []
    stories: list[int] = []
    selected: bool = False
    guids: list[Guid] = []
    ifc_global_ids: list[IfcGlobalId] = []
    where: list[Condition] = []
    columns: list[str] = []
    limit: int = Field(100, ge=1, le=ROWS)
    offset: int = Field(0, ge=0)


class PropertiesInput(Wire):
    search: str = ""
    limit: int = Field(50, ge=1, le=ROWS)


class CommandsInput(Wire):
    keywords: list[str] = Field(min_length=1, max_length=8)


class CommandInput(Wire):
    name: str


class CallInput(Wire):
    name: str
    params: dict[str, Any] = {}
    page_token: str | None = None


class ImageInput(Wire):
    guid: Guid | None = None
    width: int = Field(1024, ge=64, le=4096)


class PropertyValue(Wire):
    guid: Guid
    property: str
    value: bool | int | float | str | list[str]


class Step(Wire):
    command: str
    params: dict[str, Any] = {}


class ChangeInput(Wire):
    title: str = Field(min_length=1, max_length=200)
    properties: list[PropertyValue] = Field([], max_length=PROPERTY_VALUES)
    steps: list[Step] = Field([], max_length=STEPS)


class ApplyInput(ChangeInput):
    basis: str


class ShowGroup(Wire):
    color: Color = "#d92d20"
    guids: list[Guid] = []
    ifc_global_ids: list[IfcGlobalId] = []


class ShowInput(Wire):
    mode: Literal["highlight", "select", "clear"] = "highlight"
    groups: list[ShowGroup] = []
    zoom: bool = True


class PublishInput(Wire):
    file_name: str = Field(min_length=1)
    translator: str | None = None


class ElementRow(Wire):
    guid: str
    type: str
    element_id: str | None
    story: int | None
    values: dict[str, Any] = {}


class ChangeRow(Wire):
    guid: str | None
    type: str | None
    element_id: str | None
    story: int | None
    action: Literal["set", "create", "modify", "delete"]
    field: str | None = None
    before: Any = None
    after: Any = None


class Applied(Wire):
    changes: list[ChangeRow]
    verified: int
    unverified: int
    undo_name: str
    also_changed: list[ChangeRow] = []
