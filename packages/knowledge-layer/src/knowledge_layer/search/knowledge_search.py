import logging
from dataclasses import dataclass
from typing import Any

from agent.common.action_outcome import ActionOutcome
from agent.common.action_rows import ActionRow
from agent.common.model_overrides import AgentGroup
from agent.common.model_overrides import follow_group
from agent.common.search_row import search_row_fields
from agent.knowledge.unread_shelves import noting_unread
from agent.knowledge.unread_shelves import with_unread_note
from knowledge_layer.browse import SEARCH_SHELVES
from knowledge_layer.browse import unread_here
from knowledge_layer.search import scope as search_scope
from knowledge_layer.search.ranked_search import RankedSearch

from .chunk_noise import noise_filter_enabled
from .document_groups import GROUP_BY_DOCUMENT

logger = logging.getLogger(__name__)

EMPTY_QUERY_REFUSAL = (
    "Provide a `query` that names the fact or passage you need "
    "(e.g. 'OIB-RL 2 Fluchtweglänge GK 4'). "
    "If you already have an indexed file name from the inventory, "
    "also pass `file_name=`."
)

LITERAL_MODES = frozenset({"exact", "regex"})

NARROWED_BY_FILES = ("folder", "file_name", "doc_class", "title_contains")


def _filter_fields(node: Any) -> set[str]:
    if isinstance(node, list):
        return set().union(*(_filter_fields(child) for child in node))
    if not isinstance(node, dict):
        return set()
    fields: set[str] = set()
    for key, value in node.items():
        fields |= _filter_fields(value) if key in {"$and", "$or"} else {key}
    return fields


def scoped_filters(filters: dict | None, shelf: str | None) -> tuple[dict | None, str | None] | str:
    from knowledge_layer.vector_store import INDEXED_FIELDS
    from knowledge_layer.vector_store import TEXT_FIELDS

    if not filters:
        return filters, shelf
    if "shelf" in filters:
        named = filters["shelf"]
        filters = {key: value for key, value in filters.items() if key != "shelf"}
        if shelf is None and not isinstance(named, str):
            return '`shelf` is an argument, not a filter: pass `shelf="project"`, "office" or "base".'
        shelf = shelf or named
    unknown = sorted(_filter_fields(filters) - (INDEXED_FIELDS - set(TEXT_FIELDS)))
    if unknown:
        return (
            f"`filters` cannot filter on {', '.join(map(repr, unknown))}: no such indexed field. "
            "Use `doc_class`, `file_name`, `folder`, `shelf` or `document_type` to narrow the search."
        )
    return filters or None, shelf


@dataclass(frozen=True, slots=True)
class SearchArgs:
    query: str
    filters: dict | None
    doc_class: str | None
    title_contains: str | None
    file_name: str | None
    folder: str | None
    mode: str
    context: int | None
    grouping: str | None
    stemmed: bool
    shelf: str | None
    document_type: str | None
    refers_to: str | None
    limit: int | None = None


def _document_type_refusal(document_type: str) -> str | None:
    from agent.knowledge.dossier import DOCUMENT_TYPES

    if document_type in DOCUMENT_TYPES:
        return None
    return (
        f"Invalid document_type {document_type!r}. Valid values: {', '.join(DOCUMENT_TYPES)}. "
        "Omit `document_type` to search every kind of document."
    )


def _reference_refusal(refers_to: str) -> str | None:
    from knowledge_layer.references import reference_keys_for

    if reference_keys_for(refers_to):
        return None
    return (
        f"`refers_to` does not recognise {refers_to!r}. It takes a norm by its number (`EN 1992`), a law by its "
        "paragraph (`§ 5 BauO`), a plan number (`A-101`) or a kind of document in the documents' own words "
        "(`Brandschutzkonzept`). For a law by its name, leave `refers_to` out and put the name in `query`."
    )


def parse_args(
    *,
    query: str,
    filters: dict | None,
    doc_class: str | None,
    title_contains: str | None,
    file_name: str | None,
    folder: str | None,
    match: str,
    context: int | None,
    group_by: str | None,
    stemmed: bool,
    shelf: str | None,
    document_type: str | None,
    refers_to: str | None,
    limit: int | None = None,
) -> SearchArgs | str:
    query = (query or "").strip()
    if not query:
        return EMPTY_QUERY_REFUSAL
    scoped = scoped_filters(filters, shelf)
    if isinstance(scoped, str):
        return scoped
    filters, shelf = scoped
    if doc_class is not None:
        from agent.knowledge.document_classification import DOCUMENT_CLASSES
        from agent.knowledge.document_classification import canonical_doc_class

        current_doc_class = canonical_doc_class(doc_class)
        if current_doc_class is None:
            valid = ", ".join(DOCUMENT_CLASSES)
            return (
                f"Invalid doc_class {doc_class!r}. Valid values: {valid}. Omit `doc_class` to search every Dokumentart."
            )
        doc_class = current_doc_class
    document_type = (document_type or "").strip().casefold().replace(" ", "_") or None
    if document_type is not None and (refusal := _document_type_refusal(document_type)):
        return refusal
    refers_to = (refers_to or "").strip() or None
    if refers_to is not None and (refusal := _reference_refusal(refers_to)):
        return refusal
    return SearchArgs(
        query=query,
        filters=filters,
        doc_class=doc_class,
        title_contains=(title_contains or "").strip() or None,
        file_name=(file_name or "").strip() or None,
        folder=(folder or "").strip().strip("/") or None,
        mode=(match or "meaning").strip().lower(),
        context=context,
        grouping=(group_by or "").strip().lower() or None,
        stemmed=stemmed,
        shelf=shelf,
        document_type=document_type,
        refers_to=refers_to,
        limit=limit,
    )


def mode_refusal(args: SearchArgs, match_modes) -> str | None:
    if args.mode in {"meaning", *LITERAL_MODES} and args.mode not in match_modes:
        return f"`match={args.mode}` is not available in this configuration."
    if args.grouping not in (None, GROUP_BY_DOCUMENT):
        return f'`group_by` takes "{GROUP_BY_DOCUMENT}" or nothing.'
    if args.grouping and args.mode != "meaning":
        return (
            '`group_by="document"` groups a ranked search. The exact and regex modes already end with '
            "every matching file and its count."
        )
    if args.stemmed and args.mode != "exact":
        return '`stemmed` finds inflected forms in a literal search: pass it with `match="exact"`.'
    return None


def ranked_refusal(args: SearchArgs) -> str | None:
    if args.mode != "meaning":
        return (
            '`match` must be "meaning" (ranked by what a passage says), "exact" (every literal occurrence) '
            'or "regex" (every match of a pattern).'
        )
    if args.context is not None:
        return (
            '`context` shows lines around a hit, and only `match="exact"` or `match="regex"` '
            "has hits to show them around."
        )
    return None


class KnowledgeSearch:
    def __init__(
        self,
        config: Any,
        retriever: Any,
        *,
        rerank_llm: Any = None,
        requery_llm: Any = None,
        cross_encoder: Any = None,
    ) -> None:
        self.config = config
        self.retriever = retriever
        self.rerank_llm = rerank_llm
        self.requery_llm = requery_llm
        self.cross_encoder = cross_encoder
        self.top_k = config.top_k
        self.max_per_document = config.max_chunks_per_document
        self.drop_noise = noise_filter_enabled(config.drop_ocr_noise)

    @property
    def rerank_llm(self) -> Any:
        return follow_group(self._rerank_llm, AgentGroup.SMALL)

    @rerank_llm.setter
    def rerank_llm(self, llm: Any) -> None:
        self._rerank_llm = llm

    @property
    def requery_llm(self) -> Any:
        return follow_group(self._requery_llm, AgentGroup.SMALL)

    @requery_llm.setter
    def requery_llm(self, llm: Any) -> None:
        self._requery_llm = llm

    @property
    def reranks(self) -> bool:
        return self._rerank_llm is not None or self.cross_encoder is not None

    async def search(self, query: str, *, path: str | None = None, **arguments: Any) -> str:
        if path is not None and str(path).strip():
            try:
                arguments["shelf"], arguments["folder"], arguments["file_name"] = path_scope(
                    str(path), arguments["shelf"], arguments["folder"], arguments["file_name"]
                )
            except ValueError as refusal:
                ActionRow("search", **search_row_fields(query, arguments["match"], None, None, None)).finish("error")
                return str(refusal)
        outcome = ActionOutcome()
        row = ActionRow(
            "search",
            **search_row_fields(
                query, arguments["match"], arguments["folder"], arguments["file_name"], arguments["shelf"]
            ),
        )
        try:
            with noting_unread() as unread:
                result = await self._answer(outcome, query=query, **arguments)
        except BaseException:
            row.finish("error")
            raise
        if any(arguments[name] for name in NARROWED_BY_FILES) and unread:
            result = with_unread_note(
                result, unread_here(unread.values(), SEARCH_SHELVES.get(arguments["shelf"] or ""))
            )
            outcome.incomplete = True
        outcome.settle(row, default="error")
        return result

    async def _answer(self, outcome: ActionOutcome, **arguments: Any) -> str:
        args = parse_args(**arguments)
        if isinstance(args, str):
            return args
        from agent.common.retrieval_settings import get_retrieval_setting
        from knowledge_layer.browse import entries_on_shelf
        from knowledge_layer.browse import folder_keys_by_collection

        budgets = (
            get_retrieval_setting("knowledge.top_k", self.top_k),
            get_retrieval_setting("knowledge.max_chunks_per_document", self.max_per_document),
        )
        base_collection = search_scope.resolve_base_collection(self.config)
        targets, refusal = entries_on_shelf(self._collections(base_collection), args.shelf)
        refusal = refusal or mode_refusal(args, self.config.match_modes)
        if refusal:
            return refusal
        if args.mode in LITERAL_MODES:
            return await self._literal(outcome, args, targets)
        refusal = ranked_refusal(args)
        if refusal:
            return refusal
        folder_keys: dict[str, list[str]] = {}
        if args.folder:
            folder_keys = await folder_keys_by_collection(self.config, targets, args.folder)
            targets = [entry for entry in targets if entry.collection in folder_keys]
            if not targets:
                return (
                    f"No file in scope is filed in the folder {args.folder!r}. "
                    "`list_files` shows the folders that exist and what is in them."
                )
        search = RankedSearch(self, outcome, args, targets, base_collection, budgets, folder_keys=folder_keys)
        return await search.answer()

    def _collections(self, base_collection: str) -> list:
        from knowledge_layer.browse import _session_collection

        return search_scope.restrict_scope_to_turn(
            search_scope.scoped_collections_for_site(self.config, _session_collection(), base_collection)
        )

    async def _literal(self, outcome: ActionOutcome, args: SearchArgs, targets: list) -> str:
        from agent.common.action_rows import emit_literal_search
        from knowledge_layer.browse import exact_search
        from knowledge_layer.vector_store import plan

        emit_literal_search(args.mode)
        pushdown = plan(
            doc_class=None,
            folder=None,
            file_name=args.file_name,
            document_type=args.document_type,
            refers_to=args.refers_to,
        )
        return await exact_search(
            targets,
            args.query,
            search_config=self.config,
            retriever=self.retriever,
            file_name=args.file_name,
            folder=args.folder,
            doc_class=args.doc_class,
            title_contains=args.title_contains,
            filters=pushdown.narrow(args.filters, user_shelf=False),
            regex_mode=args.mode == "regex",
            context=args.context,
            stemmed=bool(args.stemmed),
            limit=args.limit,
            shelf=None,  # already applied to ``targets``
            outcome=outcome,
        )


def path_scope(
    path: str, shelf: str | None, folder: str | None, file_name: str | None
) -> tuple[str | None, str | None, str | None]:
    from agent.common.estate_paths import MOUNT_SHELVES
    from agent.common.estate_paths import PathRefused
    from agent.common.estate_paths import file_name_candidates
    from agent.common.estate_paths import parse_estate_path

    try:
        parsed = parse_estate_path(path)
    except PathRefused as refusal:
        raise ValueError(str(refusal)) from refusal
    if parsed.path == "/":
        return shelf, folder, file_name
    if parsed.mount is None or parsed.mount == "drafts":
        raise ValueError(
            f'"{path}" is no place knowledge_search reads: /project/, /office/, /personal/, /chat/, /law/oib/ '
            "or a folder in one."
        )
    shelf_value = {"office_shelf": "office"}.get(MOUNT_SHELVES[parsed.mount], MOUNT_SHELVES[parsed.mount])
    leaf_file = file_name_candidates(parsed.leaf)[0] if parsed.leaf else None
    return shelf or shelf_value, folder or (parsed.folder or None), file_name or leaf_file
