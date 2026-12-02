from __future__ import annotations

import re
import unicodedata

from agent import project_context
from agent.common.tool_declaration import NotASource
from agent.common.tool_declaration import Restricted
from agent.common.tool_declaration import RestrictedKind
from agent.common.tool_declaration import Scripts
from agent.common.tool_declaration import ToolDeclaration
from agent.common.tool_declaration import declare
from nat.plugin_api import Builder
from nat.plugin_api import FunctionBaseConfig
from nat.plugin_api import FunctionInfo
from nat.plugin_api import register_function

from .draft_store import DRAFT_ROOT
from .draft_store import get_draft_backend
from .draft_store import modernize_draft_path

MAX_VIEW_TITLE_CHARS = 120

MAX_VIEW_BYTES = 256 * 1024

_MAX_SLUG_CHARS = 60

_VIEWPORT_UNIT = re.compile(r"(?<![\w+/.-])(?:\d+(?:\.\d+)?|\.\d+)(?:vh|svh|lvh|dvh|vmax)\b", re.IGNORECASE)

_ROOT_SELECTOR = r"(?::root|html|body)(?![\w-])"

_FULL_HEIGHT_ROOT = re.compile(
    rf"(?<![\w.#-]){_ROOT_SELECTOR}(?:\s*,\s*{_ROOT_SELECTOR})*\s*\{{[^{{}}]*?(?<![\w-])((?:min-)?height\s*:\s*100%)",
    re.IGNORECASE,
)

_GERMAN_LETTERS = str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue", "Ä": "Ae", "Ö": "Oe", "Ü": "Ue", "ß": "ss"})

_SHOW_VIEW_DESCRIPTION = (
    "Shows a small interactive HTML page live in the chat, above your reply: a chart, a comparison, a "
    "schedule, a calculator. Use it freely whenever seeing or trying something beats reading about it. "
    "`html`: a self-contained document or fragment (at most 256 KB) with its scripts and "
    "styles inline: nothing loads from another host (no CDN, no fetch, XHR or WebSocket) and images are data: "
    "or blob: only, so put the data and any code in the page. Theme variables on :root: --background, "
    "--foreground, --muted, "
    "--muted-foreground, --card, --border, --primary, --accent, --destructive, --warning, --success, --info, "
    "--chart-1 to --chart-6, --radius, --font-sans, --font-mono; a base sheet already sets text colour and "
    "font on a transparent background. Helper classes: .stack .grid .panel .table .badge (with .success "
    ".warning .destructive .info) .chart. The content sets the frame's height: give a chart a fixed pixel "
    "height, never vh units. `path` (`" + DRAFT_ROOT + "<name>.html`) defaults to one made from `title`; the "
    "page is also a file the person can download or keep."
)

_NO_CONVERSATION = (
    "Error: This run belongs to no conversation, so there is no working directory. Nothing was shown. Do not retry."
)


declare(
    ToolDeclaration(
        name="show_view",
        nat_type="show_view",
        chat=True,
        evidence=NotASource("shows an HTML page the agent wrote as a live view"),
        corpus=None,
        status="status.action.viewShown",
        step="view",
        writes_project_state=False,
        needs=frozenset(),
        scripts=Scripts.IN_THE_RUN,
        restricted=Restricted(
            RestrictedKind.NO_COLLECTION_CONTENT,
            "writes and shows the conversation's own HTML draft; reads no collection",
        ),
    )
)


class ShowViewConfig(FunctionBaseConfig, name="show_view"): ...


def view_slug(title: str) -> str:
    ascii_title = unicodedata.normalize("NFKD", title.translate(_GERMAN_LETTERS)).encode("ascii", "ignore").decode()
    slug = re.sub(r"[^a-z0-9]+", "-", ascii_title.lower()).strip("-")
    return slug[:_MAX_SLUG_CHARS].rstrip("-") or "view"


def viewport_refusal(html: str) -> str | None:
    unit = _VIEWPORT_UNIT.search(html)
    full = _FULL_HEIGHT_ROOT.search(html)
    found = unit.group(0) if unit else full.group(1) if full else None
    if found is None:
        return None
    return (
        f"Error: The page uses `{found}`, which sizes it by the viewport; the frame grows with its content, so "
        "the view would grow forever. Nothing was shown. Let the content set the height and give a chart a "
        "fixed pixel height, then call show_view again."
    )


def _view_path(path: str | None, title: str) -> tuple[str, str | None]:
    if path is None or not path.strip():
        return f"{DRAFT_ROOT}{view_slug(title)}.html", None
    candidate = modernize_draft_path(path.strip())
    name = candidate[len(DRAFT_ROOT) :]
    if not candidate.startswith(DRAFT_ROOT) or ".." in candidate or not name.lower().endswith(".html"):
        return candidate, (
            f"Error: `{candidate}` is not a view path. Use `{DRAFT_ROOT}<name>.html`, or leave `path` out. "
            "Nothing was shown."
        )
    return candidate, None


def _input_refusal(title: str, html: str) -> str | None:
    if not title:
        return "Error: `title` is empty. Name the view in a few words. Nothing was shown."
    if len(title) > MAX_VIEW_TITLE_CHARS:
        return f"Error: `title` has {len(title)} characters; at most {MAX_VIEW_TITLE_CHARS}. Nothing was shown."
    if not html.strip():
        return "Error: `html` is empty. Nothing was shown."
    size = len(html.encode("utf-8"))
    if size > MAX_VIEW_BYTES:
        return (
            f"Error: `html` is {size // 1024} KB; at most {MAX_VIEW_BYTES // 1024} KB. Put less data in the page. "
            "Nothing was shown."
        )
    return viewport_refusal(html)


async def run_show_view(title: str, html: str, path: str | None = None) -> str:
    title = " ".join(title.split())
    refusal = _input_refusal(title, html)
    if refusal is not None:
        return refusal
    view_path, refusal = _view_path(path, title)
    if refusal is not None:
        return refusal
    conversation_id = project_context.get_conversation_id_from_context()
    if not conversation_id:
        return _NO_CONVERSATION
    backend = await get_draft_backend(conversation_id)
    refusal = await backend.ashow(view_path, html, title)
    if refusal is not None:
        return f"Error: {refusal} Nothing was shown."
    return (
        f"Shown to the person above your reply as {title} ({view_path}). Do not restate it. "
        "To change it, call show_view again with the same path."
    )


@register_function(config_type=ShowViewConfig)
async def show_view(tool_config: ShowViewConfig, builder: Builder):
    yield FunctionInfo.from_fn(run_show_view, description=_SHOW_VIEW_DESCRIPTION)
