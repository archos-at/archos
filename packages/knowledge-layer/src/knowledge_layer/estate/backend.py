from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable
from collections.abc import Sequence
from dataclasses import replace
from typing import TYPE_CHECKING
from typing import Any

from deepagents.backends.protocol import BackendProtocol
from deepagents.backends.protocol import EditResult
from deepagents.backends.protocol import FileInfo
from deepagents.backends.protocol import GlobResult
from deepagents.backends.protocol import GrepResult
from deepagents.backends.protocol import LsResult
from deepagents.backends.protocol import ReadResult
from deepagents.backends.protocol import WriteResult

from agent.common.estate_paths import EstatePath
from agent.common.estate_paths import Mount
from agent.common.estate_paths import PathRefused
from agent.common.estate_paths import action_place
from agent.common.estate_paths import asked_document
from agent.common.estate_paths import mount_of_path
from agent.common.estate_paths import parse_estate_path
from agent.common.quoted_lines import one_line
from agent.common.source_records import SourceVersion
from agent.common.version_ref import VersionSelector
from agent.common.version_ref import version_line
from agent.knowledge.unread_shelves import anything_unread
from knowledge_layer import stored_pages
from knowledge_layer.browse import FileRow
from knowledge_layer.browse import fold

from . import decisions
from .constants import DEFAULT_LINE_LIMIT
from .constants import MAX_READ_CHARS
from .constants import MODEL_EXTENSIONS
from .constants import READ_FILE_TOOL
from .files import EstateFile
from .files import Resolution
from .files import ToolOutput
from .files import estate_file
from .glob import children
from .glob import glob_files
from .glob import resolve_in
from .glob import resolve_versioned
from .pages import PagesRefused
from .pages import pages_for_lines
from .pages import pages_label
from .pages import parse_pages
from .render import ReadRowFacts
from .render import _chunk_hit
from .render import _directory_message
from .render import _empty_message
from .render import _model_message
from .render import _no_such_pages
from .render import _older_revision_notice
from .render import _page_hit
from .render import _pages_field
from .render import _read_preamble
from .render import _read_trailer
from .render import _rebuilt_line
from .render import _render
from .render import _settle_listing
from .render import _settle_read
from .render import _store_down
from .render import _window_trailer

if TYPE_CHECKING:
    from .listing import Listing

logger = logging.getLogger(__name__)

FOLDER_LISTS: dict[Mount, str] = {
    "project": "project-folder-list",
    "office": "office-shelf-folder-list",
    "personal": "personal-shelf-folder-list",
}


class EstateBackend(BackendProtocol):
    def __init__(
        self,
        search_config: Any,
        *,
        page_reader: Any = None,
        rows_loader: Any = None,
        restricted_loader: Any = None,
        retriever: Any = None,
        decisions_loader: Any = None,
    ) -> None:
        self.search_config = search_config
        self._page_reader = page_reader or stored_pages.read_pages
        self._rows_loader = rows_loader
        self._restricted_loader = restricted_loader
        self._retriever = retriever
        self._decisions_loader = decisions_loader or decisions.decision_files

    def entries(self) -> list[Any]:
        from knowledge_layer.browse import _session_collection
        from knowledge_layer.search import resolve_base_collection
        from knowledge_layer.search import scoped_collections_for_site

        config = self.search_config
        return list(scoped_collections_for_site(config, _session_collection(), resolve_base_collection(config)))

    def offers_own_shelf(self) -> bool:
        from knowledge_layer.browse import own_shelf_entries

        return self._rows_loader is None and bool(own_shelf_entries(self.search_config))

    async def listable_files(self, mount: Mount | None = None) -> list[EstateFile]:
        """What a listing shows. A chat reads its person's own shelf only when a call names it."""
        from knowledge_layer.browse import personal_shelf_rows

        if self._rows_loader is not None:
            rows = await self._rows_loader()
        elif mount == "personal":
            rows = await personal_shelf_rows(self.search_config) or []
        else:
            rows = await self._load_rows()
        files = [estate_file(row) for row in rows]
        return [file for file in files if file is not None]

    async def readable_files(self, mount: Mount | None = None) -> list[EstateFile]:
        listable = await self.listable_files(mount)
        restricted = await (
            self._restricted_loader() if self._restricted_loader is not None else self._load_restricted_rows()
        )
        extra = [estate_file(row, restricted=True) for row in restricted]
        held = {file.row.key for file in listable}
        return listable + [file for file in extra if file is not None and file.row.key not in held]

    async def _load_rows(self) -> list[FileRow]:
        from agent.knowledge.restricted_collections import is_restricted_collection
        from knowledge_layer.browse import _turn_rows

        rows = list(await _turn_rows(self.search_config))
        entries = self.entries()
        held = {row.collection for row in rows}
        missing = [
            entry
            for entry in entries
            if entry.collection not in held
            and _entry_shelf(entry) == "base"
            and not is_restricted_collection(entry.collection)
        ]
        rows = list(rows) + await _rows_of(missing)
        in_scope = {entry.collection for entry in entries}
        return [row for row in rows if row.collection in in_scope]

    async def _load_restricted_rows(self) -> list[FileRow]:
        from agent.knowledge.restricted_collections import is_restricted_collection
        from agent.knowledge.restricted_use import may_name

        admitted = [
            entry
            for entry in self.entries()
            if is_restricted_collection(entry.collection) and may_name(entry.collection)
        ]
        return await _rows_of(admitted)

    async def resolve(self, parsed: EstatePath) -> Resolution:
        files = await self.readable_files(parsed.mount)
        return resolve_in(files, parsed)

    async def resolve_versioned(self, parsed: EstatePath) -> tuple[Resolution, VersionSelector | None]:
        return resolve_versioned(await self.readable_files(parsed.mount), parsed)

    async def read_file(
        self,
        file_path: str,
        *,
        pages: Any = None,
        clause: Any = None,
        offset: int = 0,
        limit: int = DEFAULT_LINE_LIMIT,
    ) -> ToolOutput:
        from agent.common.action_rows import ActionRow
        from agent.common.turn_status import lane_tool_scope

        row = ActionRow("read", target=asked_document(file_path))
        try:
            with lane_tool_scope(READ_FILE_TOOL):
                output, facts = await self._read_body(file_path, pages, clause, offset, limit)
        except BaseException:
            row.finish("error")
            raise
        _settle_read(row, output, facts, asked=_pages_field(pages, clause))
        return output

    async def _read_body(
        self, file_path: str, pages: Any, clause: Any, offset: int, limit: int
    ) -> tuple[ToolOutput, ReadRowFacts]:
        from agent.knowledge.restricted_use import may_name

        try:
            parsed = parse_estate_path(file_path)
        except PathRefused as refusal:
            return ToolOutput(str(refusal), status="error"), ReadRowFacts()
        if parsed.mount is None or parsed.leaf is None:
            return ToolOutput(_directory_message(parsed.path), status="error"), ReadRowFacts()
        if parsed.mount == "decisions":
            return await self._read_decision(parsed)
        if fold(parsed.leaf) == "readme.md":
            card = await self._folder_card(parsed)
            if card is not None:
                folder = parsed.path[: -len(parsed.leaf)]
                return ToolOutput(card.text), ReadRowFacts(card_folder=folder, card=card)
        resolution, version = await self.resolve_versioned(parsed)
        file = resolution.file
        if file is None:
            miss = ToolOutput(resolution.miss(parsed.path), status="error")
            return miss, ReadRowFacts(target=asked_document(parsed.path), missing=True)
        nameable = may_name(file.row.collection)
        facts = ReadRowFacts(
            target=file.row.file_name if nameable else None,
            title=file.row.display_title if nameable and file.row.display_title != file.row.file_name else None,
            shelf=file.row.shelf,
        )
        if file.row.file_name.lower().endswith(MODEL_EXTENSIONS):
            return ToolOutput(_model_message(file)), facts
        clause_text = str(clause).strip().strip(".") if clause is not None else ""
        if clause_text and version is not None:
            message = f"clause= reads the current version from the index; read {parsed.path} with pages= instead."
            return ToolOutput(message, status="error"), facts
        if clause_text:
            return await self._read_clause(file, clause_text, resolution.note), facts
        try:
            wanted = parse_pages(pages)
        except PagesRefused as refusal:
            return ToolOutput(str(refusal), status="error"), replace(facts, refused_pages=True)
        output = await self._read_pages(file, wanted, offset, limit, resolution.note, version)
        return output, facts

    async def decision_log(self) -> decisions.DecisionLog:
        """The project's decisions, or why there are none to show."""
        try:
            return await self._decisions_loader()
        except decisions.DecisionsUnread as unread:
            return decisions.DecisionLog(refusal=str(unread))

    async def _read_decision(self, parsed: EstatePath) -> tuple[ToolOutput, ReadRowFacts]:
        log = await self.decision_log()
        if log.refusal:
            return ToolOutput(log.refusal, status="error"), ReadRowFacts()
        output, file = decisions.read(log.files, parsed)
        if file is None:
            return replace(output, text=log.noted(output.text)), ReadRowFacts(
                target=asked_document(parsed.path), missing=True
            )
        return output, ReadRowFacts(target=asked_document(file.path), title=one_line(file.statement))

    async def _list_decisions(self, row: Any, parsed: EstatePath, depth: int) -> ToolOutput:
        log = await self.decision_log()
        if log.refusal:
            row.finish("error")
            return ToolOutput(log.refusal, status="error")
        listed = decisions.list_folder(log.files, parsed, depth=depth)
        if listed.output.status == "error":
            row.finish("empty", missing=True)
        else:
            row.finish("ok", counts={"files": listed.files, "folders": listed.folders})
        return replace(listed.output, text=log.noted(listed.output.text))

    async def _page_text(
        self,
        file: EstateFile,
        wanted: set[int] | None,
        *,
        opening: bool = False,
        version: VersionSelector | None = None,
    ) -> stored_pages.PageText | None:
        pinned = {"version": version} if version is not None else {}
        return await self._page_reader(
            file.row.collection,
            file.row.file_name,
            wanted=wanted,
            document_id=file.row.document_id,
            opening=opening,
            **pinned,
        )

    async def _read_pages(
        self,
        file: EstateFile,
        wanted: list[int] | None,
        offset: int,
        limit: int,
        note: str,
        version: VersionSelector | None = None,
    ) -> ToolOutput:
        opening = not wanted and file.paged and offset <= 0 and limit == DEFAULT_LINE_LIMIT
        try:
            text = await self._page_text(file, set(wanted) if wanted else None, opening=opening, version=version)
        except stored_pages.StoredReadRefused as refusal:
            return ToolOutput(str(refusal), status="error")
        except Exception:  # noqa: BLE001 - an outage is said as one, never as an empty document
            logger.warning("estate read: the store could not be read for a document", exc_info=True)
            return ToolOutput(_store_down(file), status="error")
        if text is None or (not text.pages and not (wanted and text.page_count)):
            return ToolOutput(_empty_message(file), status="empty")
        if wanted and not any(number in text.by_number for number in wanted):
            return ToolOutput(_no_such_pages(file, text, wanted), status="empty")
        if not file.paged:
            return await asyncio.to_thread(self._render_window, file, text, wanted, offset, limit, note)
        mapped_note = ""
        if wanted is None and (offset > 0 or limit != DEFAULT_LINE_LIMIT):
            wanted = pages_for_lines(text.pages, offset, limit)
            mapped_note = (
                f"This document has pages: offset/limit were read as lines and mapped to page(s) "
                f"{pages_label(wanted)}. Address pages with pages= next time."
            )
        outline = ""
        if wanted is None:
            first = next((page.number for page in text.pages if page.text.strip()), text.pages[0].number)
            wanted = [first]
            outline = "" if version is not None else await self._outline(file)
        return await asyncio.to_thread(
            self._render_pages, file, text, wanted, note=note, extra_note=mapped_note, outline=outline
        )

    def _render_pages(
        self,
        file: EstateFile,
        text: stored_pages.PageText,
        wanted: list[int],
        *,
        note: str,
        extra_note: str,
        outline: str,
    ) -> ToolOutput:
        served: list[stored_pages.Page] = []
        missing: list[int] = []
        used = 0
        stopped_at: int | None = None
        for number in wanted:
            page = text.by_number.get(number)
            if page is None:
                missing.append(number)
                continue
            if served and used + len(page.text) > MAX_READ_CHARS:
                stopped_at = number
                break
            served.append(page)
            used += len(page.text)
        version = SourceVersion.of(text.served)
        hits = tuple(_page_hit(file, page, budget=MAX_READ_CHARS, version=version) for page in served)
        preamble = _read_preamble(file, text, served)
        served_line = version_line(file.row.file_name, text.served)
        notices = [line for line in (note, extra_note, served_line, _older_revision_notice(file)) if line]
        trailer = _read_trailer(file, text, served, wanted, missing, stopped_at, outline)
        return _render(hits, preamble=preamble, notices=notices, trailer=trailer, tool=READ_FILE_TOOL)

    def _render_window(
        self,
        file: EstateFile,
        text: stored_pages.PageText,
        wanted: list[int] | None,
        offset: int,
        limit: int,
        note: str,
    ) -> ToolOutput:
        lines = "\n\n".join(page.text for page in text.pages if page.text).split("\n")
        start = max(0, offset)
        end = min(len(lines), start + max(1, limit))
        if start >= len(lines):
            return ToolOutput(f"{file.path} has {len(lines)} line(s); offset {offset} is past the end.", status="empty")
        window = "\n".join(lines[start:end])
        page = stored_pages.Page(
            number=0, text=window, source=text.pages[0].source, content_types=text.pages[0].content_types
        )
        hit = _page_hit(file, page, budget=MAX_READ_CHARS, paged=False, version=SourceVersion.of(text.served))
        preamble = f"{one_line(file.path)}, lines {start + 1}-{end} of {len(lines)}."
        trailer = _window_trailer(text, wanted, end if end < len(lines) else None)
        notices = [line for line in (note, version_line(file.row.file_name, text.served), _rebuilt_line(text)) if line]
        return _render((hit,), preamble=preamble, notices=notices, trailer=trailer, tool=READ_FILE_TOOL)

    async def _outline(self, file: EstateFile) -> str:
        from knowledge_layer.read_passage import PassageTarget
        from knowledge_layer.read_passage import _outline_block
        from knowledge_layer.read_passage import outline_for

        target = PassageTarget(
            collection=file.row.collection,
            file_name=file.row.file_name,
            shelf=file.row.shelf,
            document_id=file.row.document_id,
        )
        try:
            outline = await outline_for([target], file.row.file_name)
        except Exception:  # noqa: BLE001 - the outline is an index beside the page, never worth the read
            logger.info("estate read: no outline for a document", exc_info=True)
            return ""
        return _outline_block(file.row.document_id or file.row.file_name, outline.entries) if outline.entries else ""

    async def _read_clause(self, file: EstateFile, clause: str, note: str) -> ToolOutput:
        from agent.common.clause_labels import shown_clause
        from knowledge_layer.read_passage import PassageTarget
        from knowledge_layer.read_passage import read_place
        from knowledge_layer.read_passage import with_subclauses

        target = PassageTarget(
            collection=file.row.collection,
            file_name=file.row.file_name,
            shelf=file.row.shelf,
            document_id=file.row.document_id,
        )
        place = await read_place([target], clause, None, clause)
        if place.failures and not place.chunks:
            return ToolOutput(_store_down(file), status="error")
        if not place.chunks:
            return ToolOutput(
                f'{file.path} has no clause "{clause}". `read_file` without `clause` returns its contents.',
                status="empty",
            )
        document = file.row.document_id or file.row.file_name
        subtree = await with_subclauses([target], document, place.clause, place.chunks, clause)
        hits = await asyncio.to_thread(lambda: tuple(_chunk_hit(file, chunk) for chunk in subtree.chunks))
        preamble = f"{one_line(file.path)}, clause {one_line(shown_clause(clause))}."
        notices = [line for line in (note, _older_revision_notice(file)) if line]
        return _render(hits, preamble=preamble, notices=notices, trailer=subtree.trailer, tool=READ_FILE_TOOL)

    async def _abstracts(self, files: Sequence[EstateFile], mount: Mount | None) -> dict[str, list[str]]:
        from agent.knowledge.folder_cards import listing_abstracts

        from .listing import abstracts_by_folder
        from .listing import collections_of

        collections = collections_of([file for file in files if file.mount == mount])
        try:
            return abstracts_by_folder(await listing_abstracts(collections))
        except Exception:  # noqa: BLE001 - the abstract is a line beside the counts, never worth the listing
            logger.info("estate: no folder abstracts", exc_info=True)
            return {}

    async def _described(self, mount: Mount | None) -> dict[str, str]:
        from agent.common.merged_routes import merged_call
        from agent.project_context import get_project_id_from_context
        from agent.tools.workspace.register import read_operation_result

        operation = FOLDER_LISTS.get(mount) if mount is not None else None
        project_id = get_project_id_from_context()
        if operation is None or (mount == "project" and not project_id):
            return {}
        named = {"projectId": project_id} if mount == "project" else {}
        try:
            listed = await read_operation_result(*merged_call(operation, named))
        except Exception:  # noqa: BLE001 - a description is a line beside the counts, never worth the listing
            logger.info("estate: no folder descriptions", exc_info=True)
            return {}
        folders = listed.structured.get("folders") if listed and not listed.is_error and listed.structured else None
        if not isinstance(folders, list):
            return {}
        return {
            folder["path"]: folder["description"]
            for folder in folders
            if isinstance(folder, dict) and isinstance(folder.get("path"), str) and folder.get("description")
        }

    async def _folder_card(self, parsed: EstatePath) -> Listing | None:
        from .listing import has_real_readme
        from .listing import render_readme
        from .listing import stored_folder

        if parsed.mount is None:
            return None
        files = await self.listable_files(parsed.mount)
        folder = stored_folder(files, parsed.mount, "" if parsed.mount == "law" else parsed.folder)
        if folder is None or has_real_readme(files, parsed.mount, folder):
            return None
        return render_readme(files, parsed, abstracts=await self._abstracts(files, parsed.mount))

    async def ls(self, path: str | None, *, depth: int = 1, drafts: bool = False) -> ToolOutput:
        from agent.common.action_rows import ActionRow

        from .listing import render_folder
        from .listing import render_root

        row = ActionRow("list", **action_place(path))
        try:
            try:
                parsed = parse_estate_path(path, directory=True)
            except PathRefused as refusal:
                row.finish("error")
                return ToolOutput(str(refusal), status="error")
            if parsed.mount == "decisions":
                return await self._list_decisions(row, parsed, max(1, int(depth or 1)))
            files = await self.listable_files(parsed.mount)
            if parsed.mount is None and parsed.path == "/":
                decided = await self.decisions_beside(path, decisions.mount_line)
                listing = render_root(
                    files,
                    drafts=drafts,
                    own_shelf=self.offers_own_shelf(),
                    more=[decided.text] if decided.text else [],
                )
            else:
                in_flight = await _in_flight([file for file in files if file.mount == parsed.mount])
                abstracts, described = await asyncio.gather(
                    self._abstracts(files, parsed.mount), self._described(parsed.mount)
                )
                listing = render_folder(
                    files,
                    parsed,
                    abstracts=abstracts,
                    described=described,
                    in_flight=in_flight,
                    depth=max(1, min(int(depth or 1), 4)),
                )
        except BaseException:
            row.finish("error")
            raise
        _settle_listing(row, listing)
        return ToolOutput(listing.text, status="error" if listing.error else "ok")

    async def glob(self, pattern: str, path: str | None = None) -> ToolOutput:
        from agent.common.action_rows import ActionRow

        from .listing import render_glob

        row = ActionRow("list", query=(pattern or "").strip(), **action_place(path))
        try:
            if path:
                try:
                    parse_estate_path(path, directory=True)
                except PathRefused as refusal:
                    row.finish("error")
                    return ToolOutput(str(refusal), status="error")
            asked = mount_of_path(path) == "decisions"
            listing = None if asked else render_glob(await self.listable_files(mount_of_path(path)), pattern, path)
            decided = await self.decisions_beside(path, lambda files: decisions.globbed(files, pattern, path))
        except BaseException:
            row.finish("error")
            raise
        files = (listing.files or 0 if listing else 0) + decided.count
        nothing = "error" if decided.failed or anything_unread() else "empty"
        row.finish("ok" if files else nothing, counts={"files": files})
        text = "\n\n".join(part for part in (listing.text if listing else "", decided.text) if part)
        return ToolOutput(text, status="error" if asked and decided.failed else "ok")

    async def decisions_beside(
        self, path: str | None, answer: Callable[[list[decisions.DecisionFile]], tuple[str, int]]
    ) -> decisions.Beside:
        """What a call finds among the decisions: asked for by path, or because it named no place at all."""
        asked = mount_of_path(path) == "decisions"
        if not asked and (path or "").strip() not in ("", "/"):
            return decisions.Beside()
        log = await self.decision_log()
        if log.refusal:
            unanswered = asked or log.refusal == decisions.UNREAD
            return decisions.Beside(log.refusal if unanswered else "", failed=unanswered)
        text, count = answer(log.files)
        return decisions.Beside(log.noted(text) if count or asked else "", count)

    async def grep(
        self,
        pattern: str,
        *,
        path: str | None = None,
        glob: str | None = None,
        output_mode: str = "files_with_matches",
        max_count: int | None = None,
        mode: str = "exact",
        stemmed: bool = False,
        context: int = 0,
    ) -> ToolOutput:
        from .grep import search

        return await search(
            self,
            pattern,
            path=path,
            glob=glob,
            output_mode=output_mode,
            max_count=max_count,
            mode=mode,
            stemmed=stemmed,
            context=context,
            retriever=self._retriever,
        )

    async def aread(self, file_path: str, offset: int = 0, limit: int = 2000) -> ReadResult:
        from deepagents.backends.utils import slice_read_response

        try:
            parsed = parse_estate_path(file_path)
        except PathRefused:
            return ReadResult(error="invalid_path")
        if parsed.mount is None or parsed.leaf is None:
            return ReadResult(error="is_directory")
        file = (await self.resolve(parsed)).file
        if file is None:
            return ReadResult(error="file_not_found")
        text = await self._page_text(file, None)
        if text is None:
            return ReadResult(error="file_not_found")
        body = "\n".join(f"<!-- page {page.number} -->\n{page.text}" for page in text.pages)
        return slice_read_response({"content": body, "encoding": "utf-8"}, offset, limit)

    async def als(self, path: str) -> LsResult:
        files = await self.listable_files(mount_of_path(path))
        return LsResult(entries=[FileInfo(path=entry, is_dir=entry.endswith("/")) for entry in children(files, path)])

    async def aglob(self, pattern: str, path: str | None = None) -> GlobResult:
        files = await self.listable_files(mount_of_path(path))
        return GlobResult(matches=[FileInfo(path=file.path) for file in glob_files(files, pattern, path)])

    async def agrep(
        self, pattern: str, path: str | None = None, glob: str | None = None, *, max_count: int | None = None
    ) -> GrepResult:
        return GrepResult(matches=[], truncated=True)

    async def awrite(self, file_path: str, content: str) -> WriteResult:
        return WriteResult(error=f"{file_path} is read-only (permission denied); drafts are written under /drafts/")

    async def aedit(
        self,
        file_path: str,
        old_string: str,
        new_string: str,
        replace_all: bool = False,  # noqa: FBT001, FBT002 - positional, to match the backend protocol
    ) -> EditResult:
        return EditResult(error=f"{file_path} is read-only (permission denied); drafts are edited under /drafts/")


async def _in_flight(files: Sequence[EstateFile]) -> list[str]:
    from knowledge_layer.browse import _in_flight as in_flight

    collections = sorted({file.row.collection for file in files if file.row.collection})
    if not collections:
        return []
    try:
        return await asyncio.to_thread(in_flight, collections)
    except Exception:  # noqa: BLE001 - a status read never costs the listing
        return []


def _entry_shelf(entry: Any) -> str | None:
    from knowledge_layer.browse import _entry_shelf as entry_shelf

    return entry_shelf(entry)


async def _rows_of(entries: Sequence[Any]) -> list[FileRow]:
    from knowledge_layer.browse import listed_rows

    return await listed_rows(entries) if entries else []
