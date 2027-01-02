from datetime import datetime
from typing import Annotated, Any, ClassVar, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_serializer, model_validator
from pydantic.alias_generators import to_camel

PROTOCOL = 1
WAIT_SECONDS = 25
RESULT_BYTES = 2_000_000
ROWS = 500
STEPS = 25
PROPERTY_VALUES = 2000
SELECTION_GUIDS = 50
CHANGE_ROWS = 5000
MESSAGE_CHARACTERS = 2000
ACCEPTED_INPUT_FIELDS = ("show.bringsIntoView",)
ACCEPTED_ANSWER_FIELDS = ("update", "takes")
TAKES_CLASSIFICATIONS = "piece.classifications"
TAKES_FILE_AGE = "state.fileAgeSeconds"
MOST_OUTCOMES_A_SYNC = 20
UPDATE_REASON = r"^[a-z][a-z0-9_]{0,39}$"

ErrorCode = Literal[
    "drift", "refused", "invalid", "archicad", "unavailable", "drawing", "timeout", "unlicensed", "internal"
]
Waiting = Literal["question", "drawing"]
UpdatePart = Literal["connector", "installer"]
UpdateOutcomeKind = Literal["staged", "started", "installed", "failed", "rolled_back", "withdrawn"]
MachineUpdates = Literal["automatic", "notify", "off"]
DownloadReason = Literal["download", "size", "sha256"]
ConnectorReason = Literal[
    "key", "signature", "manifest", "no_archive", "not_later", "pipe", DownloadReason, "unpack", "no_status", "exits"
]
Changed = Literal["none", "unknown", "all"]
Kind = Literal[
    "overview",
    "elements",
    "properties",
    "commands",
    "command",
    "call",
    "rehearse",
    "apply",
    "show",
    "zones",
    "undo",
    "publish",
    "reveal",
]
Telemetry = Literal["on", "errors", "off"]
InstallOutcome = Literal[
    "done",
    "unsuitable_tapir",
    "archicad_open",
    "no_archicad",
    "newer_installed",
    "bad_address",
    "no_rights",
    "file_locked",
    "disk_full",
    "damaged",
    "failed",
    "cancelled",
]
FailedAt = Literal["sharing", "connection"]
REPORT_FAILURES = 20
Moment = Annotated[str, StringConstraints(pattern=r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$")]
Extent = Literal["whole", "partly", "not"]
ValueStatus = Literal["own", "default", "calculated"]
Reach = Literal["reads", "writes", "replaces", "stores", "removes", "unloads", "changes", "publishes"]
Operator = Literal["eq", "ne", "lt", "lte", "gt", "gte", "contains", "empty", "notEmpty"]
Direction = Literal["clockwise", "counterclockwise"]
Guid = Annotated[str, StringConstraints(to_upper=True, pattern=r"^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$")]
InstallId = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$")]
IfcGlobalId = Annotated[str, StringConstraints(pattern=r"^[0-9A-Za-z_$]{22}$")]
Color = Annotated[str, StringConstraints(pattern=r"^#[0-9a-fA-F]{6}$")]


class CallFailed(Exception):
    def __init__(self, code: ErrorCode, message: str, changed: Changed = "none", refusal: int | None = None) -> None:
        super().__init__(message)
        self.refusal = refusal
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
    device_model: str | None
    connector_version: str
    telemetry: Telemetry = "on"


class EnrollResponse(Answer):
    token: str
    person_name: str
    organization_name: str


class Selection(Wire):
    count: int
    guids: list[Guid]
    types: dict[str, int] | None = None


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
    waiting: Waiting | None
    highlighted: bool = False
    state_hash: str | None = None


class Problem(Wire):
    reason: str
    message: str
    instance_id: str | None = None


class UpdateOutcome(Wire):
    version: str
    part: UpdatePart
    outcome: UpdateOutcomeKind
    reason: Annotated[str, StringConstraints(pattern=UPDATE_REASON)] | None
    at: str


class SyncRequest(Wire):
    protocol: int = PROTOCOL
    connector_version: str
    busy: bool
    working_on: list[str]
    wait_seconds: int
    instances: list[InstanceReport]
    problems: list[Problem]
    accepts: list[str] = [*ACCEPTED_INPUT_FIELDS, *ACCEPTED_ANSWER_FIELDS]
    telemetry: Telemetry = "on"
    machine_updates: MachineUpdates | None = None
    updates: list[UpdateOutcome] = []
    addon_version: str | None = None


class InstallRecord(Wire):
    schema_version: Literal[1] = Field(1, alias="schema")
    version: str
    action: Literal["install", "remove"]
    outcome: InstallOutcome
    installed: str | None
    quiet: bool
    at: Moment
    install: InstallId | None = None


class Failure(Wire):
    kind: str
    place: str
    during: Kind | FailedAt
    archicad_version: str | None = None
    count: int
    first_at: Moment
    last_at: Moment


class ReportRequest(Wire):
    protocol: int = PROTOCOL
    connector_version: str
    telemetry: Telemetry
    addon_version: str | None = None
    archicad_language: str | None = None
    installs: list[InstallRecord] = []
    failures: list[Failure] = []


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
    share: bool = False


class ReleaseEnvelope(Answer):
    key_id: str
    payload: str
    signature: str


class Update(Answer):
    release: ReleaseEnvelope | None = None
    connector: str | None = None
    installer: str | None = None
    withdrawn: list[str] = []


class SyncResponse(Answer):
    call: Call | None = None
    bindings: list[Binding] = []
    update: Update | None = None
    takes: list[str] = []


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
    value: str | int | float | bool | None = None


class Walk(Wire):
    start_at: Guid | None = None
    start_room: str | None = None
    direction: Direction = "clockwise"

    @model_validator(mode="after")
    def _starts_in_one_place(self) -> "Walk":
        if (self.start_at is None) == (self.start_room is None):
            raise ValueError("give either startRoom, the name of a room, or startAt, the GUID of an element")
        return self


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
    walk: Walk | None = None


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


class PropertyValue(Wire):
    guid: Guid
    property: str
    value: bool | int | float | str | list[str] | None = None
    use_default: bool = False
    calculated: bool = False

    @model_validator(mode="after")
    def _says_one_thing(self) -> "PropertyValue":
        if self.calculated:
            self.value, self.use_default = None, True
        if self.use_default == (self.value is not None):
            raise ValueError("give either value, or useDefault: true to go back to the formula or the default")
        return self


class Step(Wire):
    command: str
    params: dict[str, Any] = {}
    note: str | None = Field(None, min_length=1, max_length=300)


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
    window: Literal["current", "plan", "3d"] = "current"
    brings_into_view: bool = False


class Trail(Wire):
    """The steps of one change on Archicad's undo list, and what the elements it touches were before and after it."""

    name: str
    steps: list[str] = []
    below: str = ""
    before: dict[str, str] = {}
    after: dict[str, str] = {}


class UndoInput(Wire):
    trail: Trail


class ZonesInput(Wire):
    zones: list[Guid] = Field(min_length=1, max_length=5000)
    trail: Trail | None = None


class PublishInput(Wire):
    file_name: str = Field(min_length=1)
    translator: str | None = None


class RevealInput(Wire):
    path: str = Field(min_length=1, max_length=1000)


class SaysWhatItKnows(Wire):
    """Leaves a key out where nothing is known, for the keys a reader may never have heard of."""

    silent: ClassVar[frozenset[str]] = frozenset()

    @model_serializer(mode="wrap")
    def _without_silence(self, handler: Any) -> dict[str, Any]:
        quiet = self.silent | {to_camel(one) for one in self.silent}
        return {key: value for key, value in handler(self).items() if value is not None or key not in quiet}


type Reference = Literal["projectZero", "seaLevel", "story", "wallBase", "wallTop"]


class MeasuredFrom(SaysWhatItKnows):
    """What a height or an elevation counts from. A story's floor comes with the story, by index and by name."""

    silent = frozenset({"story", "story_name"})

    point: Reference
    story: int | None = None
    story_name: str | None = None


class ElementRow(SaysWhatItKnows):
    silent = frozenset({"measured_from"})

    guid: str
    type: str
    element_id: str | None
    story: int | None
    values: dict[str, Any] = {}
    measured_from: dict[str, MeasuredFrom] | None = None


class ChangeRow(SaysWhatItKnows):
    silent = frozenset({"before_status", "after_status", "section", "kept", "follows", "part", "unit", "measured_from"})

    guid: str | None
    type: str | None
    element_id: str | None
    story: int | None
    action: Literal["set", "create", "modify", "delete"]
    field: str | None = None
    before: Any = None
    after: Any = None
    unit: str | None = None
    before_status: ValueStatus | None = None
    after_status: ValueStatus | None = None
    section: dict[str, dict[str, float]] | None = None
    kept: bool | None = None
    follows: bool | None = None
    part: str | None = None
    measured_from: MeasuredFrom | None = None


class NotConfirmed(ChangeRow):
    found: Any = None


class Missed(Wire):
    guid: str | None
    field: str | None
    message: str
    note: str | None = None


class Touched(Wire):
    does: Reach
    what: str


class Unrehearsed(SaysWhatItKnows):
    silent = frozenset({"touches"})

    step: int
    command: str
    note: str | None
    reason: str
    touches: list[Touched] | None = None


class TakenBack(Wire):
    taken_back: bool
    why: Literal["not_last", "differs"] | None = None
    elements: list[str] = []


class Applied(SaysWhatItKnows):
    silent = frozenset(
        {"outdated_zones", "zones_follow", "answered", "missed", "rehearsed", "trail", "take_back", "stays"}
    )

    changes: list[ChangeRow]
    verified: int
    unverified: int
    undo_name: str
    also_changed: list[ChangeRow] = []
    elements: int = 0
    confirmed_elements: int = 0
    not_confirmed: list[NotConfirmed] = []
    outdated_zones: list[dict[str, Any]] | None = None
    zones_follow: bool | None = None
    answered: int | None = None
    missed: list[Missed] | None = None
    rehearsed: bool | None = None
    trail: Trail | None = None
    take_back: Extent | None = None
    stays: list[str] | None = None
