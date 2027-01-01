from collections.abc import Mapping
from hashlib import sha256
from typing import Annotated, Literal

from pydantic import StringConstraints

from cad_connector.wire import Answer, SaysWhatItKnows, Wire

PIECES_PER_REQUEST = 200
HASHES_PER_REQUEST = 5000
MESSAGE_CHARACTERS = 300

ContentHash = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
Occasion = Literal["opened", "change", "saved", "calm", "closing"]


class PiecesWanted(Wire):
    project_key: str
    hashes: list[ContentHash]


class PiecesMissing(Answer):
    missing: list[ContentHash]


class Pieces(Wire):
    project_key: str
    pieces: list[str]


class ModelState(SaysWhatItKnows):
    silent = frozenset({"file_age_seconds"})

    project_key: str
    frame: str
    elements: dict[str, ContentHash]
    occasion: Occasion
    message: str | None
    file_age_seconds: int | None = None


class StateAnswer(Answer):
    status: Literal["kept", "unchanged", "older", "missing"]
    content_hash: ContentHash | None = None
    missing: list[ContentHash] = []


def hash_of(text: str) -> str:
    return sha256(text.encode()).hexdigest()


def state_hash(frame: str, elements: Mapping[str, str]) -> str:
    return hash_of("\n".join([hash_of(frame), *sorted(f"{guid}:{one}" for guid, one in elements.items())]))
