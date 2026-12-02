from __future__ import annotations

import re
import unicodedata
from functools import cache
from pathlib import Path
from typing import Literal

from agent import project_context
from agent.cards.registry import get_card_registry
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
from .view_colours import colour_refusal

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

_GUIDE_FILE = Path(__file__).with_name("view_guide.md")

ViewForm = Literal["chart", "drawing", "control", "3d"]

_LIBRARY_FORMS: dict[str, frozenset[str]] = {
    "- Chart.js": frozenset({"chart"}),
    "- d3": frozenset({"chart", "drawing"}),
    "- three.js": frozenset({"3d"}),
}

_SHOW_VIEW_DESCRIPTION = (
    "Shows a small page you write as a live view in the answer. Before your first view in a conversation, read "
    "view_guide: when a view is right, how to place it, the theme, the layout classes and the libraries. `html`: "
    "one self-contained page, everything inline, nothing from another host; images data: or blob:; libraries "
    "only as the guide names them; at most 256 KB. Colours only as the theme's variables (var(--chart-1)), never "
    "a literal colour; the content sets the height, never vh. Never use a view to hand over a file. `path` (`"
    + DRAFT_ROOT
    + "<name>.html`) defaults from `title`; the same path again updates the view."
)

_VIEW_GUIDE_DESCRIPTION = (
    "Returns the guide to show_view: when a view earns its place and when words, a table or a block are better, "
    "where to place it in the answer, the theme variables, layout classes and libraries, with worked examples. "
    "`form` (chart, drawing, control, 3d) keeps only that form's library notes; leave it out for all."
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
    return viewport_refusal(html) or colour_refusal(html)


def view_position(path: str) -> int | None:
    registry = get_card_registry()
    if registry is None:
        return None
    for index, card in enumerate(registry.snapshot()):
        if card.get("type") == "document_draft" and card.get("path") == path:
            return index + 1
    return None


def _shown(title: str, path: str) -> str:
    position = view_position(path)
    place = (
        f"Write [[card:{position}]] on a line of its own where the reader needs it: a sentence before it says what "
        "it shows, the sentence after it gives the one takeaway. Unplaced, it lands after your answer. "
        if position is not None
        else ""
    )
    return (
        f"Shown as {title} ({path}). {place}Don't describe what the view already shows. To change it, call "
        "show_view again with the same path."
    )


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
    return _shown(title, view_path)


@cache
def _guide() -> str:
    return _GUIDE_FILE.read_text(encoding="utf-8")


def view_guide_text(form: ViewForm | None = None) -> str:
    if form is None:
        return _guide()
    return "\n".join(
        line
        for line in _guide().split("\n")
        if not any(line.startswith(bullet) and form not in forms for bullet, forms in _LIBRARY_FORMS.items())
    )


async def run_view_guide(form: ViewForm | None = None) -> str:
    return view_guide_text(form)


@register_function(config_type=ShowViewConfig)
async def show_view(tool_config: ShowViewConfig, builder: Builder):
    yield FunctionInfo.from_fn(run_show_view, description=_SHOW_VIEW_DESCRIPTION)


declare(
    ToolDeclaration(
        name="view_guide",
        nat_type="view_guide",
        chat=True,
        evidence=NotASource("returns the fixed guide to drawing a view"),
        corpus=None,
        status="status.action.viewShown",
        step="view",
        writes_project_state=False,
        needs=frozenset(),
        scripts=Scripts.IN_THE_RUN,
        restricted=Restricted(RestrictedKind.NO_COLLECTION_CONTENT, "returns a fixed text; reads no collection"),
    )
)


class ViewGuideConfig(FunctionBaseConfig, name="view_guide"): ...


@register_function(config_type=ViewGuideConfig)
async def view_guide(tool_config: ViewGuideConfig, builder: Builder):
    yield FunctionInfo.from_fn(run_view_guide, description=_VIEW_GUIDE_DESCRIPTION)
