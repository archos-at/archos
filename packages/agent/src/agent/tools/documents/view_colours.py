from __future__ import annotations

import re
from dataclasses import dataclass

_SETTER = re.compile(r"(?<![A-Za-z0-9_-])([A-Za-z][A-Za-z-]{0,40})[ \t]{0,8}[:=][ \t]{0,8}")

_COLOUR_PROPERTY = re.compile(
    r".*(?:colou?r|fill|stroke|background|fillstyle|strokestyle|shadow|outline|border(?:top|right|bottom|left|block|inline)?)"
)

_VALUE_END = re.compile(r"[;{}<>\n]")
_MAX_VALUE = 200

_HIDDEN = re.compile(r"var\([^()]*(?:\([^()]*\)[^()]*)*\)|url\([^)]*\)|&#x?[0-9a-fA-F]+;", re.IGNORECASE)

_HEX = re.compile(r"(?<![\w&])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])")
_FUNCTION = re.compile(r"(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\([^()]*\)", re.IGNORECASE)

_NAMED: dict[str, tuple[int, int, int]] = {
    "black": (0, 0, 0),
    "white": (255, 255, 255),
    "gray": (128, 128, 128),
    "grey": (128, 128, 128),
    "silver": (192, 192, 192),
    "lightgray": (211, 211, 211),
    "lightgrey": (211, 211, 211),
    "darkgray": (169, 169, 169),
    "darkgrey": (169, 169, 169),
    "whitesmoke": (245, 245, 245),
    "gainsboro": (220, 220, 220),
    "red": (255, 0, 0),
    "darkred": (139, 0, 0),
    "crimson": (220, 20, 60),
    "firebrick": (178, 34, 34),
    "tomato": (255, 99, 71),
    "salmon": (250, 128, 114),
    "orange": (255, 165, 0),
    "darkorange": (255, 140, 0),
    "gold": (255, 215, 0),
    "yellow": (255, 255, 0),
    "green": (0, 128, 0),
    "darkgreen": (0, 100, 0),
    "lime": (0, 255, 0),
    "limegreen": (50, 205, 50),
    "seagreen": (46, 139, 87),
    "teal": (0, 128, 128),
    "blue": (0, 0, 255),
    "navy": (0, 0, 128),
    "royalblue": (65, 105, 225),
    "steelblue": (70, 130, 180),
    "dodgerblue": (30, 144, 255),
    "skyblue": (135, 206, 235),
    "lightblue": (173, 216, 230),
    "cyan": (0, 255, 255),
    "aqua": (0, 255, 255),
    "purple": (128, 0, 128),
    "magenta": (255, 0, 255),
    "fuchsia": (255, 0, 255),
    "pink": (255, 192, 203),
    "brown": (165, 42, 42),
    "beige": (245, 245, 220),
    "ivory": (255, 255, 240),
    "linen": (250, 240, 230),
    "wheat": (245, 222, 179),
    "tan": (210, 180, 140),
    "maroon": (128, 0, 0),
    "olive": (128, 128, 0),
}
_NAME = re.compile(rf"(?<![\w#.-])({'|'.join(sorted(_NAMED, key=len, reverse=True))})(?![\w-])", re.IGNORECASE)

_SHOWN = 3


@dataclass(frozen=True)
class LiteralColour:
    value: str
    property: str
    use: str


def _rgb(value: str) -> tuple[int, int, int] | None:
    lower = value.lower()
    if lower in _NAMED:
        return _NAMED[lower]
    if lower.startswith("#"):
        digits = lower[1:]
        if len(digits) in {3, 4}:
            digits = "".join(digit * 2 for digit in digits[:3])
        return int(digits[0:2], 16), int(digits[2:4], 16), int(digits[4:6], 16)
    if lower.startswith("rgb"):
        numbers = re.findall(r"\d+(?:\.\d+)?%?", lower)
        if len(numbers) >= 3:
            return tuple(  # type: ignore[return-value]
                round(float(n[:-1]) * 2.55) if n.endswith("%") else min(255, round(float(n))) for n in numbers[:3]
            )
    return None


def _hue(rgb: tuple[int, int, int]) -> tuple[float, float, float, float]:
    r, g, b = (channel / 255 for channel in rgb)
    high, low = max(r, g, b), min(r, g, b)
    lightness = (high + low) / 2
    spread = high - low
    if spread == 0:
        return 0.0, 0.0, lightness, 0.0
    saturation = spread / (1 - abs(2 * lightness - 1)) if lightness not in {0, 1} else 0.0
    if high == r:
        hue = 60 * (((g - b) / spread) % 6)
    elif high == g:
        hue = 60 * ((b - r) / spread + 2)
    else:
        hue = 60 * ((r - g) / spread + 4)
    return hue, saturation, lightness, spread


def _theme_variable(value: str, prop: str) -> str:
    text = (
        "fill" not in prop and "stroke" not in prop and "background" not in prop and prop.endswith(("color", "colour"))
    )
    rgb = _rgb(value)
    if rgb is None:
        return "--foreground" if text else "--chart-1"
    hue, saturation, lightness, chroma = _hue(rgb)
    if saturation < 0.2 or chroma < 0.12:
        if text:
            return "--foreground" if lightness < 0.5 else "--primary-foreground"
        return "--muted" if lightness >= 0.5 else "--foreground"
    if hue < 20 or hue >= 330:
        return "--destructive"
    if hue < 70:
        return "--warning"
    if hue < 170:
        return "--success"
    if hue < 260:
        return "--info"
    return "--chart-1"


def _colours_in(value: str) -> list[str]:
    hidden = _HIDDEN.sub(" ", value)
    matches = [*_HEX.finditer(hidden), *_FUNCTION.finditer(hidden), *_NAME.finditer(hidden)]
    return [match.group(0) for match in sorted(matches, key=lambda match: match.start())]


def _setter_value(html: str, end: int) -> str:
    window = html[end : end + _MAX_VALUE]
    stop = _VALUE_END.search(window)
    return window[: stop.start()] if stop else window


def literal_colours(html: str) -> list[LiteralColour]:
    found: dict[str, LiteralColour] = {}
    for setter in _SETTER.finditer(html):
        name = setter.group(1)
        if not _COLOUR_PROPERTY.fullmatch(name.lower().replace("-", "")):
            continue
        for colour in _colours_in(_setter_value(html, setter.end())):
            found.setdefault(colour.lower(), LiteralColour(colour, name, _theme_variable(colour, name.lower())))
    return list(found.values())


def colour_refusal(html: str) -> str | None:
    colours = literal_colours(html)
    if not colours:
        return None
    shown = "; ".join(f"`{c.value}` in {c.property}: var({c.use})" for c in colours[:_SHOWN])
    more = f" and {len(colours) - _SHOWN} more" if len(colours) > _SHOWN else ""
    return (
        f"Error: The page sets literal colours, which break in dark mode: {shown}{more}. Nothing was shown. "
        "Use only the theme's variables (text on a filled colour takes its -foreground, a series --chart-1 to "
        "--chart-6, a tint color-mix(in srgb, var(--destructive) 20%, transparent)), then call show_view again."
    )
