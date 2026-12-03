from __future__ import annotations

import io
import re
import time
from collections.abc import Callable
from collections.abc import Iterator
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal
from typing import get_args

from agent.common import decisions
from agent.drawings import sheet_figures
from agent.drawings import sheet_scale
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Figure
from agent.drawings.sheet_types import Point
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import inert

SLOT = "sheet:reading"
SYMBOL_SLOT = "sheet:symbol"
TIMEOUT_S = 25.0
IMAGE_LONG_SIDE_PX = 1568
MAX_LABELS = 40
MAX_LINES = 200
MAX_SPACES = 40
MAX_LABEL_CHARS = 30
_MEASURES = ("scale_note", "level_mark", "opening_size")
MAX_LINE_CHARS = 80
LIKELY = 0.5
ALSO_MEANT = 0.2
MAX_MEANINGS = 2
PAPER = 255
TAG_COLOUR = (220, 30, 30)
NONE = "none"
PAGE_RENDER = "page_render"
FONTS = ("DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "FreeSans.ttf")

Use = Literal[
    "living",
    "bedroom",
    "kitchen",
    "dining",
    "bathroom",
    "wc",
    "hall",
    "corridor",
    "stair",
    "lift",
    "storage",
    "wardrobe",
    "utility",
    "technical",
    "shaft",
    "office",
    "meeting",
    "classroom",
    "shop",
    "garage",
    "balcony",
    "terrace",
    "outside",
    "other",
]
USES: dict[Use, str] = {
    "living": "Living room",
    "bedroom": "Bedroom or children's room",
    "kitchen": "Kitchen or kitchenette",
    "dining": "Dining room",
    "bathroom": "Bathroom with a bath or shower",
    "wc": "WC or toilet without a bath or shower",
    "hall": "Entrance hall or lobby",
    "corridor": "Corridor or passage",
    "stair": "Staircase",
    "lift": "Lift shaft or lift lobby",
    "storage": "Storage room or cellar compartment",
    "wardrobe": "Walk-in wardrobe",
    "utility": "Utility, laundry or cleaning room",
    "technical": "Plant, technical or electrical room",
    "shaft": "Service shaft or duct, too small to enter",
    "office": "Office or study",
    "meeting": "Meeting or common room",
    "classroom": "Classroom or group room",
    "shop": "Shop, sales or retail space",
    "garage": "Garage or parking",
    "balcony": "Balcony or loggia",
    "terrace": "Terrace or roof terrace",
    "outside": "Outside the building: garden, yard, street",
    "other": "Some other use",
}
assert set(USES) == set(get_args(Use))

SYMBOL_KINDS: dict[str, str] = {
    "door": "A door: its leaf in a wall opening, drawn with a swing arc or as a diagonal line from the hinge",
    "window": "A window: thin parallel lines across the thickness of a wall",
    "wc": "A WC or urinal: a bowl shaped like a D or an egg, its flat end against a wall, with no tap mark",
    "basin": "A washbasin or sink: a rectangle or bowl with a small tap mark at its edge by the wall",
    "shower": "A shower tray: a square, often with a cross or a drain dot",
    "bath": "A bathtub: a long rounded rectangle against a wall",
    "column": "A column or pillar",
    "stair": "A stair or a step",
    "furniture": "A piece of furniture: table, chair, bed, cupboard",
    "kitchen": "A kitchen fitting: counter, hob, fridge",
    "electrical": "An electrical symbol: socket, switch, light",
    "plumbing": "Another plumbing or heating symbol: drain, radiator, valve",
    "tree": "A tree, shrub or other planting",
    "car": "A car or parking space",
    "mark": "A drawing mark: section, north arrow, level, axis",
    "text": "Text or a number, not a symbol",
    "other": "Some other symbol",
}

_ROOM_LABEL = (
    "A whole architect's sheet, rendered from its own lines and text. The text «{text}» is printed {times} inside the "
    "drawing, at {places} (per cent of the page from the left and from the top). Is it the label of the room it "
    "stands in: a room name, or a number or code that names the room, maybe explained elsewhere on the sheet?"
)
_MEANS = (
    "The text «{text}» labels rooms on this sheet. Which printed line of the sheet says what it means, as a legend, "
    "key or room list does? Choose that line; choose 'none' when the label is itself the name or nothing on the sheet "
    "explains it."
)
_SPACE = (
    "The red tag {tag} marks one area of the drawing. Is that area a room a person would list in a room schedule: a "
    "room, hall, corridor, staircase or similar walk-in space?"
)
_USE = "The red tag {tag} marks one area of the drawing. What is that area used as?"
_SYMBOL = (
    "The red frame marks one symbol drawn on this sheet. What does it show? Read a legend on the sheet if it has one."
)
_SYMBOL_MEANS = (
    "The red frame marks one symbol drawn on this sheet. Which printed line of the sheet says what that symbol "
    "means, as a legend or key does? Choose 'none' when no line explains it."
)


@dataclass(frozen=True)
class LabelCandidate:
    text: str
    places: tuple[Point, ...]


@dataclass(frozen=True)
class SpaceCandidate:
    tag: str
    anchor: Point


@dataclass(frozen=True)
class Label:
    text: str
    places: tuple[Point, ...]
    names_room: float
    meanings: tuple[str, ...]

    @property
    def is_room(self) -> bool:
        return self.names_room >= LIKELY

    @property
    def name(self) -> str:
        return " / ".join(_without_label(line, self.text) for line in self.meanings) or self.text


@dataclass(frozen=True)
class Space:
    tag: str
    anchor: Point
    is_room: float
    use: Use
    sure: float


@dataclass(frozen=True)
class SheetReading:
    labels: tuple[Label, ...]
    spaces: tuple[Space, ...]
    model: str = ""


@dataclass(frozen=True)
class SymbolReading:
    kind: str
    sure: float
    meaning: str | None


def _without_label(line: str, label: str) -> str:
    stripped = re.sub(rf"^\s*{re.escape(label)}\s*[.:)\-–=]?\s+", "", line)
    return stripped or line


def _entry_key(line: str, keys: set[str]) -> str | None:
    return next((key for key in sorted(keys, key=len, reverse=True) if _without_label(line, key) != line), None)


def whole_entries(meanings: Sequence[str], lines: Sequence[str], keys: set[str]) -> tuple[str, ...]:
    entries: list[str] = []
    for meaning in meanings:
        key = _entry_key(meaning, keys)
        alike = [line for line in lines if _entry_key(line, keys) == key] if key else [meaning]
        entries.extend(_without_label(line, key) if key else line for line in alike)
    return tuple(dict.fromkeys(entries))


def _key(text: str) -> str:
    return " ".join(text.split())


def _a_measure(sheet: Sheet, figure: Figure) -> bool:
    kind = sheet_figures.classify(figure)
    if kind in _MEASURES or sheet_figures.only_an_area(figure):
        return True
    return sheet_figures.is_decimal(figure) and sheet_scale.dimension_ends(sheet, figure) is not None


def label_candidates(sheet: Sheet, inside: Callable[[Point], bool]) -> list[LabelCandidate]:
    places: dict[str, list[Point]] = {}
    for figure in sheet.figures:
        text = _key(figure.text)
        if not text or len(text) > MAX_LABEL_CHARS or not inside(figure.centre) or _a_measure(sheet, figure):
            continue
        places.setdefault(text, []).append(figure.centre)
    ordered = sorted(places.items(), key=lambda item: (-len(item[1]), item[0]))
    return [LabelCandidate(text, tuple(found)) for text, found in ordered[:MAX_LABELS]]


def _entries(text: str, labels: set[str]) -> list[str]:
    if not labels:
        return [text]
    starts = "|".join(re.escape(label) for label in sorted(labels, key=len, reverse=True))
    return [part.strip() for part in re.split(rf"\s+(?=(?:{starts})\s*[.:)=–-]\s)", text) if part.strip()]


def _printed_entries(sheet: Sheet, labels: set[str]) -> Iterator[str]:
    blocks = sheet_figures.text_blocks(sheet.figures)
    wholes = (" ".join(sheet.figures[index].text.split()) for block in blocks for index in block)
    for whole in wholes:
        if whole and whole not in labels:
            yield from (inert(part, MAX_LINE_CHARS) for part in _entries(whole, labels))


def sheet_lines(sheet: Sheet, labels: set[str]) -> list[str]:
    lines: list[str] = []
    for text in _printed_entries(sheet, labels):
        if any(char.isalpha() for char in text) and text not in lines:
            lines.append(text)
    return lines[:MAX_LINES]


def tag_name(number: int) -> str:
    letters = ""
    number += 1
    while number:
        number, rest = divmod(number - 1, 26)
        letters = chr(ord("A") + rest) + letters
    return letters


def _font(size: float):
    from PIL import ImageFont

    for name in FONTS:
        try:
            return ImageFont.truetype(name, max(6, round(size)))
        except OSError:
            continue
    return ImageFont.load_default(size=max(6.0, size))


def _rgb(colour: int) -> tuple[int, int, int]:
    return (colour >> 16) & 255, (colour >> 8) & 255, colour & 255


def _text(draw, figure: Figure, factor: float) -> None:
    x0, y0, x1, y1 = figure.box
    font = _font(figure.height * factor * 0.8)
    if figure.angle in (90, 270):
        draw.text(((x0 + x1) / 2 * factor, (y0 + y1) / 2 * factor), inert(figure.text, 40), fill=0, font=font)
        return
    draw.text((x0 * factor, y0 * factor), inert(figure.text, 40), fill=0, font=font)


def _drawn_page(sheet: Sheet, factor: float):
    from PIL import Image
    from PIL import ImageDraw

    image = Image.new("RGB", (max(1, round(sheet.width_pt * factor)), max(1, round(sheet.height_pt * factor))), "white")
    draw = ImageDraw.Draw(image)
    table = sheet.segments
    for index in range(len(table)):
        x0, y0, x1, y1 = table.ends(index)
        width = max(1, round(float(table.widths[index]) * factor))
        draw.line(
            [(x0 * factor, y0 * factor), (x1 * factor, y1 * factor)], fill=_rgb(table.colours[index]), width=width
        )
    for figure in sheet.figures:
        _text(draw, figure, factor)
    return image


def page_image(sheet: Sheet, long_side: int):
    key = ("page_image", long_side)
    if key not in sheet.memo:
        sheet.memo[key] = _page_image(sheet, long_side)
    return sheet.memo[key]


def _page_image(sheet: Sheet, long_side: int):
    render = sheet.memo.get(PAGE_RENDER)
    if render is not None:
        try:
            return render(long_side).convert("RGB")
        except Exception:  # noqa: BLE001 - the page's own linework draws it instead
            pass
    return _drawn_page(sheet, long_side / max(sheet.width_pt, sheet.height_pt))


def factor_of(sheet: Sheet, image) -> float:
    return image.width / sheet.width_pt


def page_png(
    sheet: Sheet, tags: Sequence[SpaceCandidate] = (), frame: Box | None = None, long_side: int = IMAGE_LONG_SIDE_PX
) -> bytes:
    from PIL import ImageDraw

    image = page_image(sheet, long_side).copy()
    factor = factor_of(sheet, image)
    draw = ImageDraw.Draw(image)
    font = _font(14)
    for tag in tags:
        x, y = tag.anchor[0] * factor, tag.anchor[1] * factor
        left, top, right, bottom = draw.textbbox((x, y), tag.tag, font=font, anchor="mm")
        draw.rectangle((left - 3, top - 2, right + 3, bottom + 2), fill="white", outline=TAG_COLOUR, width=2)
        draw.text((x, y), tag.tag, fill=TAG_COLOUR, font=font, anchor="mm")
    if frame is not None:
        pad = 4
        draw.rectangle(
            (frame[0] * factor - pad, frame[1] * factor - pad, frame[2] * factor + pad, frame[3] * factor + pad),
            outline=TAG_COLOUR,
            width=3,
        )
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    return buffer.getvalue()


def _percent(sheet: Sheet, places: Sequence[Point]) -> str:
    shown = ", ".join(f"({100 * x / sheet.width_pt:.0f}, {100 * y / sheet.height_pt:.0f})" for x, y in places[:8])
    return shown + (f" and {len(places) - 8} more" if len(places) > 8 else "")


def _line_options(lines: Sequence[str]) -> dict[str, str]:
    options = {f"line{number}": line for number, line in enumerate(lines)}
    options[NONE] = "No line of the sheet explains it"
    return options


def questions(
    sheet: Sheet, labels: Sequence[LabelCandidate], spaces: Sequence[SpaceCandidate], lines: Sequence[str]
) -> dict[str, dict]:
    asked: dict[str, dict] = {}
    options = _line_options(lines)
    for number, label in enumerate(labels):
        times = "once" if len(label.places) == 1 else f"{len(label.places)} times"
        asked[f"label{number}"] = decisions.noul(
            _ROOM_LABEL.format(text=inert(label.text), times=times, places=_percent(sheet, label.places)),
            true="It names the room it stands in",
            false="It is something else: a dimension, a level, a door or window mark, an axis, a title or a note",
        )
        if lines:
            asked[f"means{number}"] = decisions.choice(_MEANS.format(text=inert(label.text)), options)
    for space in spaces:
        asked[f"space{space.tag}"] = decisions.noul(
            _SPACE.format(tag=space.tag),
            true="It is a room or walk-in space a person would list",
            false="It is not: a wall or column filled in, a shaft, a door swing, a cubicle or niche inside a room, "
            "furniture, a hatch, the title block or outside the building",
        )
        asked[f"use{space.tag}"] = decisions.choice(_USE.format(tag=space.tag), USES)
    return asked


def _meanings(decision: decisions.Decision, key: str, lines: Sequence[str]) -> tuple[str, ...]:
    chosen, distribution = decision.choice(key)
    if chosen is None or chosen == NONE:
        return ()
    ranked = sorted(
        (
            (probability, option)
            for option, probability in distribution.items()
            if option.startswith("line") and probability >= ALSO_MEANT
        ),
        reverse=True,
    )
    picked = [option for _, option in ranked] or [chosen]
    if chosen not in picked:
        picked.insert(0, chosen)
    numbers = sorted(
        int(option[4:]) for option in picked[:MAX_MEANINGS] if option[4:].isdigit() and int(option[4:]) < len(lines)
    )
    return tuple(lines[number] for number in numbers)


def answered(
    decision: decisions.Decision | None,
    labels: Sequence[LabelCandidate],
    spaces: Sequence[SpaceCandidate],
    lines: Sequence[str],
) -> SheetReading | None:
    if decision is None:
        return None
    read_labels = []
    keys = {label.text for label in labels}
    for number, label in enumerate(labels):
        names = decision.noul(f"label{number}")
        if names is None:
            return None
        meanings = whole_entries(_meanings(decision, f"means{number}", lines), lines, keys) if names >= LIKELY else ()
        read_labels.append(Label(label.text, label.places, round(names, 3), meanings))
    read_spaces = []
    for space in spaces:
        is_room = decision.noul(f"space{space.tag}")
        use, distribution = decision.choice(f"use{space.tag}")
        if is_room is None:
            return None
        kind: Use = use if use in USES else "other"  # type: ignore[assignment]
        read_spaces.append(Space(space.tag, space.anchor, round(is_room, 3), kind, round(distribution.get(kind, 0), 3)))
    return SheetReading(tuple(read_labels), tuple(read_spaces), decision.model)


def _memo_key(labels: Sequence[LabelCandidate], spaces: Sequence[SpaceCandidate]) -> tuple:
    return (
        "sheet_reading",
        tuple((label.text, len(label.places)) for label in labels),
        tuple((space.tag, round(space.anchor[0]), round(space.anchor[1])) for space in spaces),
    )


def available() -> bool:
    if decisions.enabled():
        return True
    decisions.record_skipped(SLOT, decisions.SKIPPED_DISABLED)
    return False


def read(sheet: Sheet, labels: Sequence[LabelCandidate], spaces: Sequence[SpaceCandidate]) -> SheetReading | None:
    if not labels and not spaces:
        return SheetReading((), ())
    key = _memo_key(labels, spaces)
    if key in sheet.memo:
        return sheet.memo[key]
    lines = sheet_lines(sheet, {label.text for label in labels})
    state = [
        decisions.text_part(
            "An architect's sheet, the whole page, rendered from its own lines and text. Red tags mark areas the "
            "questions ask about; they are not part of the drawing."
        ),
        decisions.image_part(page_png(sheet, spaces)),
    ]
    try:
        decision = decisions.decide_blocking(
            state, questions(sheet, labels, spaces, lines), slot=SLOT, timeout=TIMEOUT_S
        )
        reading = answered(decision, labels, spaces, lines)
    except Exception:  # noqa: BLE001 - a sheet the model did not read is still measured by its linework
        return None
    if reading is not None:
        sheet.memo[key] = reading
    return reading


def _symbol_state(sheet: Sheet, box: Box, crop: bytes | None) -> list:
    page = decisions.image_part(page_png(sheet, frame=box))
    if crop is None:
        return [
            decisions.text_part("An architect's sheet, the whole page. A red frame marks the symbol asked about."),
            page,
        ]
    return [
        decisions.text_part(
            "The symbol asked about, close up and framed in red; then the whole architect's sheet with the same frame."
        ),
        decisions.image_part(crop),
        page,
    ]


def read_symbol(
    sheet: Sheet, box: Box, crop: bytes | None = None, deadline: float | None = None
) -> SymbolReading | None:
    key = ("symbol_reading", tuple(round(value) for value in box))
    if key in sheet.memo:
        return sheet.memo[key]
    left = TIMEOUT_S if deadline is None else min(TIMEOUT_S, deadline - time.monotonic())
    if left <= 0:
        return None
    lines = sheet_lines(sheet, set())
    asked = {"kind": decisions.choice(_SYMBOL, SYMBOL_KINDS)}
    if lines:
        asked["means"] = decisions.choice(_SYMBOL_MEANS, _line_options(lines))
    try:
        decision = decisions.decide_blocking(_symbol_state(sheet, box, crop), asked, slot=SYMBOL_SLOT, timeout=left)
    except Exception:  # noqa: BLE001 - a symbol the model did not name is still counted
        return None
    if decision is None:
        return None
    kind, distribution = decision.choice("kind")
    if kind not in SYMBOL_KINDS:
        return None
    meanings = _meanings(decision, "means", lines) if lines else ()
    found = SymbolReading(kind, round(distribution.get(kind, 0.0), 3), meanings[0] if meanings else None)
    sheet.memo[key] = found
    return found
