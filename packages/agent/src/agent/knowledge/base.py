from abc import ABC
from abc import abstractmethod
from collections.abc import Mapping
from collections.abc import Sequence
from typing import Any

from .schema import Chunk
from .schema import CollectionInfo
from .schema import FileInfo
from .schema import RetrievalResult

SESSION_COLLECTION_PREFIX = "s_"

READING_ORDER = "reading_order"


def reading_order(page_label: Any) -> int:
    try:
        page = int(page_label)
    except TypeError, ValueError:
        return 0
    return page if page >= 1 else 0


def metadata_int(metadata: Mapping[str, Any] | None, key: str) -> int:
    raw = (metadata or {}).get(key)
    try:
        return int(str(raw).strip())
    except ValueError:
        return 0


def section_position(metadata: Mapping[str, Any] | None) -> tuple[int, int, int]:
    part = metadata_int(metadata, "table_part") or metadata_int(metadata, "section_part")
    return (metadata_int(metadata, "section_order"), metadata_int(metadata, "line_start"), part)


DocumentPosition = tuple[int, int, int, int, int, int, str]


def document_position(metadata: Mapping[str, Any] | None, chunk_id: Any) -> DocumentPosition:
    ordinal = (metadata or {}).get("chunk_ordinal")
    numbered = isinstance(ordinal, int) and not isinstance(ordinal, bool)
    section, line, part = section_position(metadata)
    return (
        reading_order((metadata or {}).get("page_label")),
        section,
        line,
        0 if numbered else part,
        0 if numbered else 1,
        ordinal if numbered else 0,
        str(chunk_id or ""),
    )


FUSED_SCORE_KEY = "fused_score"
LEXICAL_MATCH_KEY = "lexical_match"


class RankedGroups(list[tuple[str, list[Chunk]]]):
    """``passage_limit_reached`` says passages were left unread, so documents may be missing."""

    def __init__(self, groups: Sequence[tuple[str, list[Chunk]]] = (), *, passage_limit_reached: bool = False):
        super().__init__(groups)
        self.passage_limit_reached = passage_limit_reached


class BaseRetriever(ABC):
    def __init__(self, config: dict[str, Any] | None = None):
        self.config = config or {}

    @abstractmethod
    async def retrieve(
        self,
        query: str,
        collection_name: str,
        top_k: int = 10,
        filters: dict[str, Any] | None = None,
    ) -> RetrievalResult: ...

    async def search_grouped(
        self,
        query: str,
        collection_names: list[str],
        groups: int,
        group_size: int,
        filters: dict[str, Any] | None = None,
        boost: dict[str, Any] | None = None,
    ) -> RankedGroups:
        raise NotImplementedError(f"{self.backend_name} cannot rank across collections in one query")

    def embed_query(self, text: str) -> list[float]:
        raise NotImplementedError(f"{self.backend_name} embeds no queries for a caller")

    def embedding_identity(self) -> dict[str, str]:
        return {}

    async def find_text(
        self,
        collection_name: str,
        pattern: str,
        filters: dict[str, Any] | None = None,
        limit: int = 500,
    ) -> list[Chunk] | None:
        return None

    async def fetch(
        self,
        collection_name: str,
        filters: dict[str, Any] | None,
        limit: int,
        order_by: str | None = None,
        start_from: DocumentPosition | None = None,
    ) -> list[Chunk] | None:
        return None

    @abstractmethod
    def normalize(self, raw_result: Any) -> Chunk: ...

    @property
    @abstractmethod
    def backend_name(self) -> str: ...


class BaseIngestor(ABC):
    def __init__(self, config: dict[str, Any] | None = None):
        self.config = config or {}

    @property
    @abstractmethod
    def backend_name(self) -> str: ...

    @abstractmethod
    def delete_collection(self, name: str) -> bool: ...

    @abstractmethod
    def list_collections(self) -> list[CollectionInfo]: ...

    @abstractmethod
    def get_collection(self, name: str) -> CollectionInfo | None: ...

    @abstractmethod
    def delete_document(
        self,
        document_id: str,
        file_name: str,
        collection_name: str,
        *,
        permanent: bool = False,
    ) -> bool: ...

    @abstractmethod
    def list_files(self, collection_name: str) -> list[FileInfo]: ...

    def get_document_visual_details(
        self, collection_name: str, file_name: str, *, document_id: str | None = None
    ) -> list[dict[str, Any]]:
        return []
