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

_VIEW_LIBS = "/view-libs"
_CHART_JS = f"{_VIEW_LIBS}/chart.js@4.6.2/chart.umd.min.js"
_D3 = f"{_VIEW_LIBS}/d3@7.9.2/d3.min.js"
_LUCIDE = f"{_VIEW_LIBS}/lucide@1.75.0/lucide.min.js"
_THREE = f"{_VIEW_LIBS}/three@0.187.0/"

_SHOW_VIEW_DESCRIPTION = (
    "Shows a small interactive HTML page live in the chat above your reply. Show one whenever it makes the "
    "answer clearer: numbers with a trend, comparison or distribution as a chart; anything the person can "
    "explore, switch, filter or calculate; any visual or interactive thing they ask for. The reply still gives "
    "the written answer and its sources; a static table, check, procedure or flow stays a block or ```mermaid. "
    "Never use a view to hand over a file. Never mention HTML, code, libraries or file names. `html`: "
    "everything inline, nothing from another host; images data: or blob:. Libraries: "
    f'<script src="{_CHART_JS}">, {_D3}; three.js via importmap '
    f'{{"three":"{_THREE}three.module.js","three/addons/":"{_THREE}addons/"}} (only '
    f'controls/OrbitControls.js). No emoji; icons: <script src="{_LUCIDE}">, <i data-lucide="flame"></i> '
    "(Lucide names), then lucide.createIcons(). Colours: only the theme variables on :root, never fixed "
    "colours, also in SVG fill/stroke (canvas: read them with getComputedStyle); they follow light and dark "
    "mode. --background --foreground --card --popover --secondary --muted --primary --accent --destructive "
    "--warning --success --info, each with a -foreground for text on it (--muted-foreground is secondary "
    "text); --success-subtle --warning-subtle --info-subtle --destructive-subtle tint a status area; --border "
    "--input --ring; --chart-1 to --chart-6 for series; --radius --font-sans --font-mono. The base sheet sets "
    "text and font and styles button, input, select, textarea, checkbox and range. Classes: .stack column, "
    ".row wrapping row of controls, .grid tiles, .panel muted tile, .table bordered table, .badge status chip "
    "(.success .warning .destructive .info), .tabs segmented switch of <button role=tab aria-selected> (you "
    "set aria-selected), button.primary the one main action, .chart 240px chart box. Leave html, body and the "
    "outer element without background, outer card, border, banner title or side padding; a box with its own "
    "background gets 16px padding and var(--radius) corners. Text 14px or more. Charts get fixed pixel "
    "heights; content sets the height, never vh. `path` (`" + DRAFT_ROOT + "<name>.html`) defaults from `title`."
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
        f"Shown to the reader above your reply as {title} ({view_path}). Don't mention or describe the view; "
        "reply with only what it doesn't already say. To change it, call show_view again with the same path."
    )


@register_function(config_type=ShowViewConfig)
async def show_view(tool_config: ShowViewConfig, builder: Builder):
    yield FunctionInfo.from_fn(run_show_view, description=_SHOW_VIEW_DESCRIPTION)
