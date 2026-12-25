from __future__ import annotations

from typing import Literal

from pydantic import BaseModel
from pydantic import Field

from agent.common.door_operations import FILES_BROWSE_TOOL
from agent.common.door_operations import listing_arguments
from agent.common.door_operations import lists_by_filter
from agent.common.estate_paths import MOUNT_SHELVES
from agent.common.estate_paths import OFFICE_ROOTS
from agent.common.estate_paths import PathRefused
from agent.common.estate_paths import mount_of_path
from agent.common.estate_paths import parse_estate_path
from agent.common.tool_declaration import Restricted
from agent.common.tool_declaration import RestrictedKind
from agent.common.tool_declaration import Scripts
from agent.common.tool_declaration import Source
from agent.common.tool_declaration import ToolDeclaration
from agent.common.tool_declaration import declare
from agent.common.tool_facts import note_evidence
from agent.knowledge.unread_shelves import noting_unread
from agent.knowledge.unread_shelves import with_unread_note
from nat.plugin_api import Builder
from nat.plugin_api import FunctionBaseConfig
from nat.plugin_api import FunctionInfo
from nat.plugin_api import FunctionRef
from nat.plugin_api import register_function

from .constants import DEFAULT_LINE_LIMIT

How = Literal["list", "tree", "revisions", "glob", "grep", "read"]

LISTED = frozenset({"tree", "revisions"})

FILES_BROWSE_DESCRIPTION = (
    f"Browses the office's documents as files under mounts ({', '.join(OFFICE_ROOTS)}). "
    '`how="list"` lists one folder (`path`, `/` for the mounts; `depth` 2 to 4 for the tree below); `shelf`, '
    "`name_contains`, `doc_class`, `added_since`, `topic`, `sort` and `offset` narrow and page it to matching files. "
    '`how="tree"` gives a card per folder: counts, document types, pages, dates and the current revision. '
    '`how="revisions"` lists the revisions of one document (`path`), newest first; `compare_to` shows what changed. '
    '`how="glob"` finds files by name (`pattern`), `how="grep"` finds wording inside documents (`pattern`), '
    '`how="read"` reads one document by its path (`pages` or `clause`). A read or a grep with `output_mode="content"` '
    "returns citable passages; a listing is an index, never cited."
)

declare(
    ToolDeclaration(
        name=FILES_BROWSE_TOOL,
        nat_type=FILES_BROWSE_TOOL,
        chat=False,
        evidence=Source(source="knowledge_layer"),
        corpus="documents",
        status=None,
        step=None,
        writes_project_state=False,
        needs=frozenset(),
        scripts=Scripts.IN_THE_RUN,
        restricted=Restricted(
            RestrictedKind.LISTS_NOTHING_RESTRICTED,
            "tests/knowledge_layer_tests/test_estate_read.py::test_a_guessed_restricted_path_reads_exactly_like_a_miss",
        ),
    )
)


class FilesBrowseInput(BaseModel):
    how: How = Field(
        description=(
            "list a folder, tree its folders as cards, list a document's revisions, glob file names, grep wording, "
            "or read one document."
        )
    )
    path: str | None = Field(
        default=None,
        description=(
            "An absolute path: the folder to list or tree, the folder or document a glob or grep is limited to, the "
            "document to read or whose revisions to list (its file name plus `.md`, or the bare name). A read's path "
            "may end in `@v3` or `@<version id>`."
        ),
    )
    pattern: str | None = Field(
        default=None,
        description=(
            "glob: a name pattern with `*`, `**`, `?`, `[abc]` and `{a,b}`. grep: the wording, literal unless "
            '`mode="regex"`.'
        ),
    )
    depth: int | None = Field(
        default=None, ge=1, le=4, description="list: 2 to 4 returns the tree below the folder. tree: 1 to 4, default 2."
    )
    shelf: str | None = Field(
        default=None,
        description="list, tree, revisions: one shelf (project, office_shelf, personal, session, base) instead of all.",
    )
    name_contains: str | None = Field(
        default=None, description="list, tree: words that must all appear in the file name or title."
    )
    doc_class: str | None = Field(default=None, description="list, tree: one document type.")
    added_since: str | None = Field(default=None, description="list, tree: uploaded on or after YYYY-MM-DD.")
    topic: str | None = Field(default=None, description="list, tree: files tagged with this topic.")
    sort: Literal["folder", "name", "newest"] | None = Field(default=None, description="list: the order of the files.")
    compare_to: str | None = Field(
        default=None,
        description=(
            "revisions: another revision's or file's name, or `previous`; returns what changed page by page, tables "
            "row by row."
        ),
    )
    glob: str | None = Field(default=None, description="grep: filters the file names searched.")
    output_mode: Literal["files_with_matches", "content", "count"] = Field(
        default="files_with_matches",
        description=(
            "grep: `files_with_matches` each file with its count and pages, `content` the matching pages as "
            "citable passages, `count` occurrences per file."
        ),
    )
    max_count: int | None = Field(default=None, gt=0, description="grep: caps the matches returned.")
    mode: Literal["exact", "regex"] = Field(
        default="exact", description="grep: `regex` takes a regular expression in Python syntax, case-insensitive."
    )
    stemmed: bool = Field(default=False, description="grep: also matches inflected forms.")
    context: int = Field(default=0, ge=0, le=3, description="grep with `content`: lines around each match.")
    pages: str | int | None = Field(
        default=None, description='read: the pages to read ("3", "3-5", "3,7,11"; at most 30).'
    )
    clause: str | None = Field(
        default=None, description='read: one clause of a structured document ("3.5.2", or a table’s caption).'
    )
    offset: int | None = Field(
        default=None, ge=0, description="read: the first line of a text file. list: how many files to skip."
    )
    limit: int | None = Field(
        default=None, ge=1, description="read: how many lines of a text file. list: how many files a page holds."
    )


NEEDS_PATTERN = '`how="{how}"` needs `pattern`.'

NEEDS_PATH = (
    '`how="{how}"` needs `path`, the document\'s absolute path or file name; `how="list"` with `path="/"` shows '
    "the mounts."
)

SHELF_BY_PATH = (
    '`shelf` narrows `how="list"`, `"tree"` and `"revisions"`; a glob, a grep and a read take the shelf from the '
    "mount their `path` starts with."
)


DECISIONS_BY_PATH = (
    'Decisions are listed with `how="list"` and a path, found with `"glob"` and `"grep"`. What was done to one stands '
    "in project-get `view: decision`."
)


def shelf_of_path(path: str | None) -> str | None:
    try:
        mount = parse_estate_path(path, directory=True).mount
    except PathRefused:
        return None
    return MOUNT_SHELVES.get(mount) if mount else None


class FilesBrowseConfig(FunctionBaseConfig, name=FILES_BROWSE_TOOL):
    knowledge_search: FunctionRef = Field(
        default=FunctionRef("knowledge_search"),
        description="The `knowledge_retrieval` instance whose collection scope the files are read in.",
    )


@register_function(config_type=FilesBrowseConfig)
async def files_browse(config: FilesBrowseConfig, builder: Builder):
    from knowledge_layer.browse import listing
    from knowledge_layer.browse import unread_here

    from .backend import EstateBackend

    search_config = builder.get_function_config(config.knowledge_search)
    estate = EstateBackend(search_config)

    async def _browse(arguments: FilesBrowseInput) -> str:
        with noting_unread() as unread:
            text, found = await _answer(arguments)
        if found and arguments.how == "read":
            return text
        return with_unread_note(text, unread_here(unread.values(), shelf_of_path(arguments.path)))

    async def _answer(arguments: FilesBrowseInput) -> tuple[str, bool]:
        given = arguments.model_dump(exclude_none=True)
        if arguments.how == "revisions" and not (arguments.path or "").strip():
            return NEEDS_PATH.format(how="revisions"), False
        if mount_of_path(arguments.path) == "decisions" and arguments.how in ("list", "tree", "revisions"):
            if arguments.how == "revisions" or lists_by_filter(given):
                return DECISIONS_BY_PATH, False
            output = await estate.ls(arguments.path, depth=arguments.depth or (2 if arguments.how == "tree" else 1))
            return output.text, True
        if arguments.how in LISTED or lists_by_filter(given):
            return await listing(search_config, **listing_arguments(given)), True
        if arguments.shelf is not None:
            return SHELF_BY_PATH, False
        pattern = (arguments.pattern or "").strip()
        if arguments.how == "list":
            output = await estate.ls(arguments.path or "/", depth=arguments.depth or 1)
        elif arguments.how == "glob":
            if not pattern:
                return NEEDS_PATTERN.format(how="glob"), False
            output = await estate.glob(pattern, arguments.path)
        elif arguments.how == "grep":
            if not pattern:
                return NEEDS_PATTERN.format(how="grep"), False
            output = await estate.grep(
                pattern,
                path=arguments.path,
                glob=arguments.glob,
                output_mode=arguments.output_mode,
                max_count=arguments.max_count,
                mode=arguments.mode,
                stemmed=arguments.stemmed,
                context=arguments.context,
            )
        elif not (arguments.path or "").strip():
            return NEEDS_PATH.format(how="read"), False
        else:
            output = await estate.read_file(
                arguments.path or "",
                pages=arguments.pages,
                clause=arguments.clause,
                offset=arguments.offset or 0,
                limit=arguments.limit or DEFAULT_LINE_LIMIT,
            )
        if arguments.how in ("list", "glob") and output.status != "error":
            note_evidence(output.text)
        return output.text, arguments.how != "read" or output.status != "error"

    yield FunctionInfo.from_fn(_browse, input_schema=FilesBrowseInput, description=FILES_BROWSE_DESCRIPTION)
