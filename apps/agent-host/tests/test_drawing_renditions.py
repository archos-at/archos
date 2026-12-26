from __future__ import annotations

import io
import threading

import ezdxf
import pypdfium2
import pytest
from agent_testing.cadastre import PARCELS
from agent_testing.cadastre import R12Writer
from agent_testing.cadastre import bev_partial_dxf
from agent_testing.measured_child import run_python
from fastapi import APIRouter
from fastapi import FastAPI
from fastapi.testclient import TestClient
from matplotlib.figure import Figure

from agent.drawings.dxf_source import read_dxf
from agent.drawings.parcels import read_parcels
from agent_host.drawings import dxf_pdf
from agent_host.drawings.dxf_pdf import render_pdf
from agent_host.drawings.sheet import choose_sheet
from agent_host.drawings.sheet import scale_bar_metres
from agent_host.drawings.text_layer import placed_texts
from agent_host.routes import drawing_renditions
from agent_host.routes.drawing_renditions import DXF_RENDITION_PATH
from agent_host.routes.drawing_renditions import add_drawing_rendition_routes
from agent_host.routes.drawing_renditions import page_title
from agent_host.routes.drawing_renditions import source_name

TOKEN = "real-secret"  # pragma: allowlist secret


def _dxf_bytes(doc: ezdxf.document.Drawing) -> bytes:
    stream = io.StringIO()
    doc.write(stream)
    return stream.getvalue().encode("utf-8")


def _generic_dxf(insunits: int | None, width: float, height: float) -> bytes:
    doc = ezdxf.new("R2010")
    doc.header["$INSUNITS"] = 0 if insunits is None else insunits  # ezdxf's own default is metres
    doc.modelspace().add_lwpolyline([(0, 0), (width, 0), (width, height), (0, height)], close=True)
    return _dxf_bytes(doc)


def _page(pdf: bytes) -> pypdfium2.PdfPage:
    return pypdfium2.PdfDocument(pdf)[0]


def _text(pdf: bytes, page: int = 0) -> str:
    return pypdfium2.PdfDocument(pdf)[page].get_textpage().get_text_range()


def _centre_mm(pdf: bytes, needle: str) -> float:
    textpage = _page(pdf).get_textpage()
    index = textpage.get_text_range().index(needle)
    left = textpage.get_charbox(index)[0]
    right = textpage.get_charbox(index + len(needle) - 1)[2]
    return (left + right) / 2 / 72 * 25.4


def test_a_header_less_bev_file_keeps_every_parcel_number():
    source = read_dxf(bev_partial_dxf())
    numbers = [insert.attribs[0].dxf.text for insert in source.doc.modelspace().query("INSERT[layer=='GN']")]
    assert numbers == [number for number, _at, _boundary in PARCELS]
    assert set(source.standin_blocks) == {"FIG020", "FIG024", "GN1", "GN1G", "MBNR"}
    assert source.doc.audit().has_fixes is False


def test_a_katastralmappe_says_where_it_is_and_what_it_is_worth():
    cadastre = read_dxf(bev_partial_dxf()).cadastre
    assert cadastre is not None
    assert (cadastre.meridian, cadastre.epsg) == (34, 31256)
    assert cadastre.cadastral_communities == ("16117",)
    assert cadastre.parcel_numbers == tuple(number for number, _at, _boundary in PARCELS)
    assert cadastre.has_tax_cadastre_parcels is True


def test_the_page_is_to_scale_measured_on_the_pdf():
    pdf = render_pdf(read_dxf(bev_partial_dxf()), title="Katasterauszug")
    width, height = _page(pdf).get_size()
    assert (round(width / 72 * 25.4), round(height / 72 * 25.4)) == (210, 297)
    text = _text(pdf)
    assert "1:500" in text
    assert "A4 hoch" in text
    assert _centre_mm(pdf, "124") - _centre_mm(pdf, "123/4") == pytest.approx(70.0, abs=1.0)


def test_the_page_carries_the_drawing_text_and_the_cadastre_warning():
    text = _text(render_pdf(read_dxf(bev_partial_dxf()), title="Katasterauszug"))
    for expected in ("123/4", "123/5", "1288", "Wiener Straße", "16117", "EPSG 31256", "Gitternord"):
        assert expected in text
    assert "Grundsteuerkataster: Die Grenzen sind graphisch ermittelt und nicht rechtsverbindlich." in text
    assert "7856F103" not in text  # the sheet marker is not page text


def test_the_page_carries_no_text_the_sheet_does_not_show():
    doc = ezdxf.new("R2010")
    doc.header["$INSUNITS"] = 6
    doc.layers.add("OLD").freeze()
    doc.layers.add("OFF").off()
    doc.blocks.new("TAG")
    sheet = doc.modelspace()
    sheet.add_lwpolyline([(0, 0), (20, 0), (20, 15), (0, 15)], close=True)
    sheet.add_text("SHOWN", dxfattribs={"insert": (1, 1)})
    sheet.add_text("FROZEN", dxfattribs={"insert": (1, 3), "layer": "OLD"})
    sheet.add_mtext("SWITCHED", dxfattribs={"insert": (1, 5), "layer": "OFF"})
    sheet.add_text("INVISIBLE", dxfattribs={"insert": (1, 7), "invisible": 1})
    tag = sheet.add_blockref("TAG", (10, 10), dxfattribs={"layer": "OLD"})
    tag.add_attrib("NO", "TAGGED", (10, 10))
    tag.add_attrib("NAME", "NAMED", (10, 12), dxfattribs={"layer": "ROOMS"})
    hidden = sheet.add_blockref("TAG", (15, 10), dxfattribs={"invisible": 1})
    hidden.add_attrib("NO", "UNSEEN", (15, 10))

    assert [placed.text for placed in placed_texts(read_dxf(_dxf_bytes(doc)))] == ["SHOWN", "NAMED"]


def test_a_paragraph_turned_by_its_direction_is_placed_turned():
    doc = ezdxf.new("R2010")
    doc.modelspace().add_mtext("UPRIGHT", dxfattribs={"text_direction": (0, 1, 0)})
    doc.modelspace().add_mtext("SLANTED", dxfattribs={"rotation": 30})

    assert [round(placed.rotation) for placed in placed_texts(read_dxf(_dxf_bytes(doc)))] == [90, 30]


def test_the_parcels_are_rebuilt_from_the_boundary_network_with_their_areas_and_neighbours():
    parcels = {parcel.number: parcel for parcel in read_parcels(read_dxf(bev_partial_dxf()).doc)}
    assert parcels["123/4"].area_m2 == pytest.approx(800.0)
    assert parcels["123/5"].area_m2 == pytest.approx(600.0)
    assert parcels["123/5"].boundary_cadastre is True
    assert parcels["124"].neighbours == ("123/5", "125/1", "1288")
    assert set(parcels["1288"].neighbours) == {"123/4", "123/5", "124", "125/1", "130", "131/2", "131/3"}
    assert all(parcel.community == "16117" for parcel in parcels.values())


def test_a_parcel_cut_open_at_the_edge_of_an_extract_has_no_area():
    dxf = R12Writer()
    dxf.polyline("GG", [(0, 0), (20, 0), (20, 30)])  # three sides only
    dxf.insert("GN", "GN1", (10, 10), "77/1", "16117")
    dxf.insert("RL", "MBNR", (-60, -60), "7856F103", "1*34*12*345*1123", height=1.0, flags=1)
    [parcel] = read_parcels(read_dxf(dxf.bytes()).doc)
    assert (parcel.number, parcel.area_m2) == ("77/1", None)


def test_the_parcel_list_is_a_page_of_text_the_index_reads():
    pdf = render_pdf(read_dxf(bev_partial_dxf()), title="Katasterauszug")
    assert len(pypdfium2.PdfDocument(pdf)) == 2
    listing = _text(pdf, page=1)
    assert "123/4 16117 Grundsteuerkataster 800 m² 123/5, 1288" in listing
    assert "123/5 16117 Grenzkataster 600 m²" in listing
    assert "nicht das Flächenausmaß des Grundbuchs" in listing


def test_a_drawing_that_is_no_katastralmappe_has_no_parcel_list():
    assert len(pypdfium2.PdfDocument(render_pdf(read_dxf(_generic_dxf(4, 20_000, 15_000)), title="Grundriss"))) == 1


def test_a_whole_cadastral_community_renders_to_a_small_file():
    dxf = R12Writer()
    size, count = 25.0, 40
    for i in range(count + 1):
        for j in range(count):
            dxf.polyline("GG", [(i * size, j * size), (i * size, (j + 1) * size)])
            dxf.polyline("GG", [(j * size, i * size), ((j + 1) * size, i * size)])
    for i in range(count):
        for j in range(count):
            x, y = i * size, j * size
            dxf.polyline("HG", [(x + 5, y + 5), (x + 15, y + 5), (x + 15, y + 14), (x + 5, y + 14), (x + 5, y + 5)])
            dxf.insert("GN", "GN1", (x + 12.5, y + 19), f"{i * count + j + 1}", "16117")
            dxf.insert("GP", "FIG024", (x, y), "", "16117*G**", height=2.5)
    dxf.insert("RL", "MBNR", (-60, -60), "7856F103", "1*34*12*345*1123", height=1.0, flags=1)
    pdf = render_pdf(read_dxf(dxf.bytes()), title="KG")
    assert len(pdf) < 2_000_000


def test_line_weights_plot_as_they_say():
    doc = ezdxf.new("R2010")
    doc.header["$INSUNITS"] = 6
    doc.modelspace().add_line((0, 0), (10, 0), dxfattribs={"lineweight": 50})
    figure = Figure(figsize=(4, 3))
    axes = figure.add_axes((0, 0, 1, 1))
    dxf_pdf._draw_model(read_dxf(_dxf_bytes(doc)), axes)
    widths = [width for collection in axes.collections for width in collection.get_linewidths()]
    widths += [line.get_linewidth() for line in axes.lines]
    assert max(widths) == pytest.approx(0.5 * 72 / 25.4, rel=0.01)


def test_a_drawing_in_millimetres_is_scaled_from_its_unit():
    text = _text(render_pdf(read_dxf(_generic_dxf(4, 20_000, 15_000)), title="Grundriss"))
    assert "1:100" in text
    assert "A3 quer" in text
    assert "Millimeter" in text
    assert "Gitternord" not in text


def test_a_drawing_that_names_no_unit_says_it_is_not_to_scale():
    text = _text(render_pdf(read_dxf(_generic_dxf(None, 20_000, 15_000)), title="Skizze"))
    assert "Nicht maßstäblich" in text
    assert "Die Datei nennt keine Einheit" in text
    assert "M 1:" not in text


@pytest.mark.parametrize(
    ("width_m", "height_m", "paper", "scale"),
    [
        (150, 100, "A3", 500),  # a Kataster extract
        (40, 30, "A3", 200),  # one parcel: too tall for A4 under its title band
        (20, 15, "A3", 100),  # a floor
        (3000, 2000, "A1", 5000),  # too coarse for A3 at 1:2000; detail before a smaller sheet
    ],
)
def test_the_most_detailed_standard_scale_on_the_smallest_sheet(width_m, height_m, paper, scale):
    sheet = choose_sheet(width_m, height_m)
    assert (sheet.paper, sheet.scale) == (paper, scale)


def test_a_drawing_too_large_for_a0_is_fitted_not_scaled():
    assert choose_sheet(80_000, 50_000).scale is None


def test_the_scale_bar_is_a_round_length_of_a_measurable_size():
    for scale in (100, 200, 500, 1000, 2000):
        assert 25 <= scale_bar_metres(scale) * 1000 / scale <= 60


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setenv("INTERNAL_API_TOKEN", TOKEN)
    monkeypatch.setenv("APP_ENV", "production")
    router = APIRouter()
    add_drawing_rendition_routes(router)
    app = FastAPI()
    app.include_router(router)
    return TestClient(app)


def test_the_route_refuses_a_caller_without_the_internal_token(client: TestClient):
    assert client.post(DXF_RENDITION_PATH, content=bev_partial_dxf()).status_code == 403


def test_the_route_answers_a_pdf_titled_after_the_original(client: TestClient):
    response = client.post(
        DXF_RENDITION_PATH,
        content=bev_partial_dxf(),
        headers={"x-internal-token": TOKEN, "x-filename": "Katasterauszug%20M%C3%B6dling.dxf"},
    )
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/pdf"
    assert response.content.startswith(b"%PDF-")
    assert "Katasterauszug Mödling" in _text(response.content)


def test_the_route_refuses_bytes_that_are_no_drawing(client: TestClient):
    response = client.post(DXF_RENDITION_PATH, content=b"not a dxf at all", headers={"x-internal-token": TOKEN})
    assert response.status_code == 422


def test_the_route_refuses_a_drawing_whose_hatch_lacks_its_parts(client: TestClient):
    pairs = ("0", "SECTION", "2", "HEADER", "9", "$ACADVER", "1", "AC1015", "0", "ENDSEC")
    pairs += ("0", "SECTION", "2", "ENTITIES", "0", "HATCH", "8", "Wand", "2", "SOLID", "0", "ENDSEC", "0", "EOF")
    broken = "\n".join(pairs).encode()
    response = client.post(DXF_RENDITION_PATH, content=broken, headers={"x-internal-token": TOKEN})
    assert (response.status_code, response.json()) == (422, {"detail": "Not a readable DXF file"})


def test_the_route_says_that_an_empty_drawing_has_nothing_to_draw(client: TestClient):
    empty = _dxf_bytes(ezdxf.new("R2010"))
    response = client.post(DXF_RENDITION_PATH, content=empty, headers={"x-internal-token": TOKEN})
    assert (response.status_code, response.json()) == (422, {"detail": "The drawing has nothing to draw"})


def test_the_plotter_is_loaded_with_the_first_drawing_and_not_with_the_route():
    loaded = "import sys, agent_host.routes.drawing_renditions\nprint('matplotlib' in sys.modules)"
    assert run_python(["-c", loaded], capture_output=True, text=True, check=True).stdout.split() == ["False"]


def test_a_declared_oversize_body_is_refused_before_it_is_read(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(drawing_renditions, "MAX_DXF_BYTES", 8)
    response = client.post(DXF_RENDITION_PATH, content=b"0" * 64, headers={"x-internal-token": TOKEN})
    assert response.status_code == 413


def test_a_render_past_its_time_answers_504_and_a_queued_one_never_starts(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
):
    started: list[str] = []

    def convert(_data: bytes, name: str | None) -> bytes:
        started.append(name or "")
        return b"%PDF-"

    monkeypatch.setattr(drawing_renditions, "_convert", convert)
    monkeypatch.setattr(drawing_renditions, "RENDER_TIMEOUT_S", 0.05)
    headers = {"x-internal-token": TOKEN}
    release = threading.Event()
    drawing_renditions._RENDERS.submit(release.wait, 30)  # the one worker is busy
    try:
        response = client.post(DXF_RENDITION_PATH, content=b"x", headers={**headers, "x-filename": "queued.dxf"})
    finally:
        release.set()
    assert response.status_code == 504
    drawing_renditions._RENDERS.submit(lambda: None).result()  # drain
    assert started == []


def test_a_title_is_a_name_never_a_path():
    assert page_title("..%2F..%2Fetc%2FLageplan.DXF") == "Lageplan"
    assert page_title("Katasterauszug_KG16117_Gst123-4.dxf") == "Katasterauszug KG16117 Gst123-4"
    assert source_name("..%2Fetc%2FLageplan.dxf") == "Lageplan.dxf"
    assert page_title(None) == "DXF-Datei"
