from __future__ import annotations

import json
import re
import time
from pathlib import Path

import pytest

from agent.tools.documents import draft_store
from agent.tools.documents import view_colours
from agent.tools.documents import views
from agent.tools.documents.draft_store import DRAFT_ROOT
from agent.tools.documents.draft_store import PRESENTED_KEY
from agent.tools.documents.draft_store import PRESENTED_TITLE_KEY
from agent.tools.documents.draft_store import DraftBackend

from .conftest import CONVERSATION
from .conftest import _bind_context
from .conftest import _draft_cards

PAGE = "<div class='panel'><canvas class='chart' style='height:240px'></canvas></div>"
VIEW = f"{DRAFT_ROOT}flaechenvergleich.html"
VIEW_LIBRARIES = (
    Path(__file__).resolve().parents[5] / "apps" / "workspace" / "bff" / "html-views" / "view-libraries.json"
)


@pytest.fixture(autouse=True)
def _views_use_the_one_store(_one_store, monkeypatch) -> None:
    async def _backend(conversation_id: str, dsn: str | None = None) -> DraftBackend:
        return DraftBackend(store=_one_store, conversation_id=conversation_id)

    monkeypatch.setattr(views, "get_draft_backend", _backend)


def _stored(store, path: str = VIEW) -> dict:
    item = store.get(draft_store.draft_namespace(CONVERSATION), path)
    assert item is not None
    return item.value


class TestShowingAView:
    async def test_it_writes_the_page_and_puts_its_card_up(self, _one_store, registry) -> None:
        answer = await views.run_show_view("Flächenvergleich", PAGE)

        assert answer == (
            f"Shown as Flächenvergleich ({VIEW}). Write [[card:1]] on a line of its own where the reader needs it: "
            "a sentence before it says what it shows, the sentence after it gives the one takeaway. Unplaced, it "
            "lands after your answer. Don't describe what the view already shows. To change it, call show_view "
            "again with the same path."
        )
        [card] = _draft_cards(registry)
        assert (card["path"], card["title"], card["version"], card["media_type"]) == (
            VIEW,
            "Flächenvergleich",
            1,
            "text/html",
        )
        stored = _stored(_one_store)
        assert (stored["content"], stored[PRESENTED_KEY], stored[PRESENTED_TITLE_KEY]) == (
            PAGE,
            True,
            "Flächenvergleich",
        )

    async def test_the_same_path_again_updates_the_same_card(self, _one_store, registry) -> None:
        await views.run_show_view("Flächenvergleich", PAGE)
        await views.run_show_view("Flächenvergleich", "<p>neu</p>", VIEW)

        [card] = _draft_cards(registry)
        assert card["version"] == 2
        assert _stored(_one_store)["content"] == "<p>neu</p>"

    async def test_a_given_path_is_kept(self, _one_store, registry) -> None:
        path = f"{DRAFT_ROOT}kosten.html"
        answer = await views.run_show_view("Kosten", PAGE, path)
        assert f"({path})" in answer
        assert _draft_cards(registry)[-1]["path"] == path

    async def test_the_text_is_stored_nfc(self, _one_store, registry) -> None:
        await views.run_show_view("Flächenvergleich", "<p>Fläche</p>")
        assert _stored(_one_store)["content"] == "<p>Fläche</p>"

    async def test_an_edit_after_showing_keeps_the_card_and_its_title(self, _one_store, registry) -> None:
        await views.run_show_view("Flächenvergleich", PAGE)
        backend = DraftBackend(store=_one_store, conversation_id=CONVERSATION)
        assert (await backend.aedit(VIEW, "240px", "300px")).error is None
        [card] = _draft_cards(registry)
        assert (card["version"], card["title"]) == (2, "Flächenvergleich")

    async def test_its_card_says_it_is_a_view(self, _one_store, registry) -> None:
        await views.run_show_view("Flächenvergleich", PAGE)
        backend = DraftBackend(store=_one_store, conversation_id=CONVERSATION)
        assert (await backend.aedit(VIEW, "240px", "300px")).error is None
        [card] = _draft_cards(registry)
        assert card["view"] is True

    async def test_an_html_file_the_agent_presents_is_not_a_view(self, _one_store, registry) -> None:
        backend = DraftBackend(store=_one_store, conversation_id=CONVERSATION)
        path = f"{DRAFT_ROOT}bericht.html"
        assert (await backend.awrite(path, "<p>Bericht</p>")).error is None
        await backend.apresent(path, "Bericht")
        [card] = _draft_cards(registry)
        assert "view" not in card


class TestTheDefaultPath:
    @pytest.mark.parametrize(
        ("title", "slug"),
        [
            ("Flächenvergleich", "flaechenvergleich"),
            ("Kosten 2026 – Variante B", "kosten-2026-variante-b"),
            ("Größe & Maße", "groesse-masse"),
            ("!!!", "view"),
        ],
    )
    def test_it_is_a_slug_of_the_title(self, title: str, slug: str) -> None:
        assert views.view_slug(title) == slug


class TestViewportHeights:
    @pytest.mark.parametrize(
        ("html", "token"),
        [
            ("<div style='height:100vh'></div>", "100vh"),
            ("<style>.a{min-height:calc(50dvh - 2px)}</style>", "50dvh"),
            ("<style>.a{height:.5svh}</style>", ".5svh"),
            ("<style>.a{height:80LVH}</style>", "80LVH"),
            ("<style>.a{font-size:2vmax}</style>", "2vmax"),
            ("<style>html,body{margin:0;height:100%}</style>", "height:100%"),
            ("<style>body {\n  min-height: 100%;\n}</style>", "min-height: 100%"),
            ("<style>:root, html { height : 100% }</style>", "height : 100%"),
        ],
    )
    async def test_it_is_refused_naming_the_token(self, html: str, token: str, registry) -> None:
        answer = await views.run_show_view("Plan", html)
        assert answer.startswith(f"Error: The page uses `{token}`")
        assert "Nothing was shown" in answer
        assert _draft_cards(registry) == []

    @pytest.mark.parametrize(
        "html",
        [
            "<p>Die VHS-Kassette und vh in Prosa</p>",
            "<style>.chart{height:240px;width:100%}</style>",
            "<style>body{margin:0}.wrap{height:100%}</style>",
            "<style>html{max-height:100%}</style>",
            "<style>.a{width:100vw}</style>",
            "<img src='data:image/png;base64,AAAA9vhQ=='>",
            "<script>document.body.style.height = '100%'</script>",
        ],
    )
    def test_other_heights_pass(self, html: str) -> None:
        assert views.viewport_refusal(html) is None

    def test_a_long_page_is_scanned_quickly(self) -> None:
        html = "body " * 50_000 + "1" * 50_000
        assert views.viewport_refusal(html) is None

    def test_a_long_digit_run_without_a_unit_is_scanned_in_linear_time(self) -> None:
        started = time.perf_counter()
        assert views.viewport_refusal("1" * 200_000) is None
        assert time.perf_counter() - started < 1


class TestRefusals:
    async def test_a_path_outside_the_working_directory_is_refused(self, registry) -> None:
        answer = await views.run_show_view("Plan", PAGE, "/projekt/plan.html")
        assert answer.startswith("Error: `/projekt/plan.html` is not a view path")
        assert _draft_cards(registry) == []

    async def test_a_path_that_is_not_html_is_refused(self, registry) -> None:
        answer = await views.run_show_view("Plan", PAGE, f"{DRAFT_ROOT}plan.md")
        assert "is not a view path" in answer

    async def test_an_empty_title_is_refused(self, registry) -> None:
        assert (await views.run_show_view("  ", PAGE)).startswith("Error: `title` is empty")

    async def test_a_long_title_is_refused(self, registry) -> None:
        assert "at most 120" in await views.run_show_view("x" * 121, PAGE)

    async def test_a_page_over_256_kb_is_refused(self, registry) -> None:
        answer = await views.run_show_view("Plan", "<p>" + "ä" * (130 * 1024) + "</p>")
        assert "at most 256 KB" in answer
        assert _draft_cards(registry) == []

    async def test_without_a_conversation_nothing_is_shown(self, monkeypatch, registry) -> None:
        _bind_context(monkeypatch, headers={}, conversation_id=None)
        assert "no conversation" in await views.run_show_view("Plan", PAGE)
        assert _draft_cards(registry) == []


class TestAnExistingFile:
    async def test_a_written_draft_at_the_path_is_not_overwritten(self, _one_store, registry) -> None:
        backend = DraftBackend(store=_one_store, conversation_id=CONVERSATION)
        assert (await backend.awrite(VIEW, "<p>mein Entwurf</p>")).error is None

        answer = await views.run_show_view("Flächenvergleich", PAGE, VIEW)

        assert answer.startswith(f"Error: Cannot show a view at {VIEW}")
        assert "Pick another path" in answer
        assert answer.endswith("Nothing was shown.")
        assert _stored(_one_store)["content"] == "<p>mein Entwurf</p>"
        assert _draft_cards(registry) == []

    async def test_a_file_a_run_made_is_not_overwritten_and_costs_no_quota(self, _one_store, registry) -> None:
        backend = DraftBackend(store=_one_store, conversation_id=CONVERSATION)
        assert await backend.awrite_run_file(VIEW, b"x" * 4096) is None

        answer = await views.run_show_view("Flächenvergleich", PAGE, VIEW)

        assert answer.startswith(f"Error: Cannot show a view at {VIEW}")
        assert _stored(_one_store)[draft_store.MADE_BY_KEY] == draft_store.MADE_BY_RUN
        usage = await backend.ausage(VIEW)
        assert usage.total_bytes == 0

    async def test_a_run_file_does_not_lower_the_projection_for_another_view(self, _one_store, registry) -> None:
        backend = DraftBackend(store=_one_store, conversation_id=CONVERSATION)
        assert await backend.awrite_run_file(f"{DRAFT_ROOT}tabelle.csv", b"x" * 4096) is None
        room = draft_store.MAX_DRAFT_BYTES
        assert await backend.ashow(VIEW, "y" * room, "Gross") is None

    async def test_a_view_is_marked_and_keeps_updating_at_its_path(self, _one_store, registry) -> None:
        await views.run_show_view("Flächenvergleich", PAGE)
        assert _stored(_one_store)[draft_store.MADE_BY_KEY] == draft_store.MADE_BY_VIEW

        backend = DraftBackend(store=_one_store, conversation_id=CONVERSATION)
        assert (await backend.aedit(VIEW, "240px", "300px")).error is None
        assert _stored(_one_store)[draft_store.MADE_BY_KEY] == draft_store.MADE_BY_VIEW

        await views.run_show_view("Flächenvergleich", "<p>neu</p>", VIEW)
        assert _stored(_one_store)["content"] == "<p>neu</p>"
        assert (await backend.ausage(VIEW)).is_binary is False


class TestPlacingAView:
    async def test_each_view_names_its_own_marker(self, _one_store, registry) -> None:
        await views.run_show_view("Grundriss EG", PAGE)
        second = await views.run_show_view("Grundriss OG", PAGE)
        assert "Write [[card:2]] on a line of its own" in second

    async def test_showing_it_again_keeps_its_marker(self, _one_store, registry) -> None:
        await views.run_show_view("Flächenvergleich", PAGE)
        await views.run_show_view("Kosten", PAGE)
        again = await views.run_show_view("Flächenvergleich", "<p>neu</p>", VIEW)
        assert "Write [[card:1]]" in again


OIB_VIEW = """<style>
.head{background:#b53c2e;color:#fff;padding:16px}
.sheet{background:#f6f4ef}
</style>
<div class="head">OIB-Richtlinie 2, Tabelle 1b</div>
<svg viewBox="0 0 100 40"><rect width="100" height="40" fill="#f6f4ef" stroke="#b53c2e"/></svg>"""

THEMED_VIEW = """<style>
.head{background:var(--destructive);color:var(--destructive-foreground);padding:16px;border-radius:var(--radius)}
.tint{background:color-mix(in srgb, var(--warning) 20%, transparent);border:1px solid var(--border)}
a:hover{color:inherit;text-decoration-color:currentColor}
</style>
<p class="tint">Die rote Linie zeigt die Grenze; grün ist erfüllt.</p>
<a href="#abc">Abschnitt</a>
<svg viewBox="0 0 100 40"><defs><linearGradient id="fade"></linearGradient></defs>
<rect width="100" height="40" fill="url(#fade)" stroke="currentColor"/><path fill="none" stroke="var(--chart-1)"/></svg>
<canvas class="chart" style="height:240px"></canvas>
<script>
const css = getComputedStyle(document.documentElement)
const ctx = document.querySelector('canvas').getContext('2d')
ctx.fillStyle = css.getPropertyValue('--chart-2').trim()
new Chart(ctx, {data: {datasets: [{backgroundColor: 'transparent', borderColor: css.getPropertyValue('--chart-1')}]}})
</script>"""


class TestLiteralColours:
    async def test_the_oib_view_with_fixed_colours_is_sent_back(self, registry) -> None:
        answer = await views.run_show_view("OIB-Richtlinie 2", OIB_VIEW)
        assert answer.startswith("Error: The page sets literal colours, which break in dark mode: ")
        assert "`#b53c2e` in background: var(--destructive)" in answer
        assert "`#fff` in color: var(--primary-foreground)" in answer
        assert "`#f6f4ef` in background: var(--muted)" in answer
        assert "Nothing was shown" in answer
        assert _draft_cards(registry) == []

    async def test_a_view_in_theme_variables_is_shown(self, registry) -> None:
        answer = await views.run_show_view("Grenzwerte", THEMED_VIEW)
        assert answer.startswith("Shown as Grenzwerte")
        assert len(_draft_cards(registry)) == 1

    @pytest.mark.parametrize(
        ("html", "colour", "use"),
        [
            ("<div style='color: rgb(181, 60, 46)'>x</div>", "rgb(181, 60, 46)", "--destructive"),
            ("<style>.a{border:1px solid hsl(120 40% 40%)}</style>", "hsl(120 40% 40%)", "--chart-1"),
            ("<rect fill='green'/>", "green", "--success"),
            ("<script>ctx.strokeStyle = '#2a78d6'</script>", "#2a78d6", "--info"),
            (
                "<script>new Chart(c, {data:{datasets:[{backgroundColor: ['#0f7a3d', 'red']}]}})</script>",
                "#0f7a3d",
                "--success",
            ),
            ("<style>.a{box-shadow:0 1px 2px rgba(0,0,0,.2)}</style>", "rgba(0,0,0,.2)", "--foreground"),
            ("<style>.a{background:linear-gradient(white, var(--card))}</style>", "white", "--muted"),
        ],
    )
    def test_each_literal_is_named_with_a_theme_variable(self, html: str, colour: str, use: str) -> None:
        [first, *_] = view_colours.literal_colours(html)
        assert (first.value, first.use) == (colour, use)

    @pytest.mark.parametrize(
        "html",
        [
            "<p>Rot, red, #b53c2e und Grün im Fließtext</p>",
            "<style>.a{color:var(--foreground);fill:none;stroke:currentColor;background:transparent}</style>",
            "<style>.a{color:inherit;border-color:initial}</style>",
            "<p>&#x2013; &#123;</p>",
            "<a href='#add'>Sprung</a>",
            "<style>.a{font-style:italic;border-radius:8px}</style>",
            "<script>const x = Math.tan(1)</script>",
        ],
    )
    def test_theme_values_and_prose_pass(self, html: str) -> None:
        assert view_colours.colour_refusal(html) is None

    def test_more_than_three_are_counted(self) -> None:
        html = "<style>.a{color:#111}.b{color:#222}.c{color:#333}.d{color:#444}.e{color:#555}</style>"
        assert "and 2 more" in (view_colours.colour_refusal(html) or "")

    def test_a_long_page_is_scanned_in_linear_time(self) -> None:
        started = time.perf_counter()
        assert view_colours.colour_refusal("color " * 40_000 + "a" * 50_000) is None
        assert time.perf_counter() - started < 1


class TestTheGuide:
    async def test_it_returns_the_whole_guide_without_a_form(self) -> None:
        guide = await views.run_view_guide()
        assert guide.startswith("# Drawing a view")
        assert "[[card:N]]" in guide

    async def test_a_form_keeps_only_its_library_notes(self) -> None:
        guide = await views.run_view_guide("control")
        assert "chart.js@" not in guide and "three@" not in guide
        assert "lucide@" in guide
        chart = await views.run_view_guide("chart")
        assert "chart.js@" in chart and "d3@" in chart and "three@" not in chart

    def test_it_names_the_helpers_the_frame_defines(self) -> None:
        bootstrap = (VIEW_LIBRARIES.parent / "bootstrap.ts").read_text(encoding="utf-8")
        guide = views.view_guide_text()
        for helper in ("ask", "fullscreen", "displayMode"):
            assert f"view.{helper}" in guide, helper
            assert re.search(rf"\b(?:get )?{helper}\b\s*[:(]", bootstrap), helper
        assert "data-display-mode" in bootstrap

    def test_the_description_points_at_the_guide_and_stays_short(self) -> None:
        assert "view_guide" in views._SHOW_VIEW_DESCRIPTION
        assert len(views._SHOW_VIEW_DESCRIPTION) < 700


GUIDE = views.view_guide_text()


class TestTheThemeItNames:
    def test_every_theme_variable_the_frame_sets_is_named(self) -> None:
        theme = (VIEW_LIBRARIES.parent / "theme.ts").read_text(encoding="utf-8")
        listed = theme.split("HTML_VIEW_THEME_VARIABLES = [", 1)[1].split("]", 1)[0]
        description = GUIDE
        for variable in re.findall(r"'(--[a-z0-9-]+)'", listed):
            chart = re.fullmatch(r"--chart-(\d)", variable)
            if chart:
                assert "--chart-1 to --chart-6" in description, variable
            elif variable.endswith("-foreground") and variable not in description:
                assert variable.removesuffix("-foreground") in description, variable
                assert "each with a -foreground" in description
            else:
                assert re.search(rf"{re.escape(variable)}(?![\w-])", description), variable

    def test_every_kit_class_is_named(self) -> None:
        kit = (VIEW_LIBRARIES.parent / "kit.ts").read_text(encoding="utf-8")
        listed = kit.split("HTML_VIEW_KIT_CLASSES = [", 1)[1].split("]", 1)[0]
        for name in re.findall(r"'([a-z]+)'", listed):
            assert re.search(rf"\.{name}(?![\w-])", GUIDE), name


class TestTheLibrariesItNames:
    def test_every_library_path_in_the_description_is_one_the_workspace_stages(self) -> None:
        catalogue = json.loads(VIEW_LIBRARIES.read_text(encoding="utf-8"))
        staged = {
            f"{catalogue['root']}/{library['package']}@{library['version']}/{file}"
            for library in catalogue["libraries"]
            for file in library["files"]
        }
        named = set(re.findall(r"/view-libs/[^\s\"`;,]+", GUIDE))

        for path in named:
            assert path in staged or any(file.startswith(path) for file in staged), path
        for library in catalogue["libraries"]:
            base = f"{catalogue['root']}/{library['package']}@{library['version']}/"
            assert any(path.startswith(base) for path in named), base
