from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

_CID_TOKEN = re.compile(r"\(cid:\d+\)")
_MOJIBAKE = re.compile(r"Ã[\x80-\xbf¡-ÿ€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]|â€|Â[\xa0-\xbf]")

MIN_JUDGEABLE_CHARS = 40

MAX_CID_SHARE = 0.10
MAX_REPLACEMENT_SHARE = 0.02
MAX_MOJIBAKE_SHARE = 0.01
MIN_VOWEL_RATIO = 0.22
MIN_LETTERS_FOR_VOWELS = 100
_VOWELS = frozenset("aeiouyäöüAEIOUYÄÖÜ")


@dataclass(frozen=True)
class TextQuality:
    chars: int
    cid_share: float
    replacement_share: float
    mojibake_share: float
    vowel_ratio: float = 0.4
    letters: int = 0

    @property
    def garbled(self) -> bool:
        if self.chars < MIN_JUDGEABLE_CHARS:
            return False
        return (
            self.cid_share > MAX_CID_SHARE
            or self.replacement_share > MAX_REPLACEMENT_SHARE
            or self.mojibake_share > MAX_MOJIBAKE_SHARE
            or (self.letters >= MIN_LETTERS_FOR_VOWELS and self.vowel_ratio < MIN_VOWEL_RATIO)
        )


_SYMBOL_FONT_BULLETS = frozenset(
    "\uf020\uf02d\uf06c\uf06e\uf071\uf076\uf0a7\uf0a8\uf0b7\uf0d8\uf0e0\uf0e8\uf0f0\uf0fc\uf0fe"
)


def _is_private_use(ch: str) -> bool:
    return unicodedata.category(ch) == "Co"


def _is_replacement(ch: str) -> bool:
    if ch == "\ufffd":
        return True
    category = unicodedata.category(ch)
    return category in ("Co", "Cs") or (category == "Cc" and ch not in "\n\r\t")


def _without_bullets(text: str) -> str:
    lines = []
    for line in text.splitlines():
        stripped = line.lstrip()
        if stripped and _is_private_use(stripped[0]):
            stripped = stripped[1:]
        lines.append("".join(ch for ch in stripped if ch not in _SYMBOL_FONT_BULLETS))
    return "\n".join(lines)


def text_quality(text: str | None) -> TextQuality:
    body = "".join(_without_bullets(text or "").split())
    if not body:
        return TextQuality(0, 0.0, 0.0, 0.0)
    cid_tokens = len(_CID_TOKEN.findall(body))
    residue = _CID_TOKEN.sub("", body)
    glyphs = len(residue) + cid_tokens
    replacement = sum(1 for ch in residue if _is_replacement(ch))
    mojibake = len(_MOJIBAKE.findall(residue))
    letters = [ch for ch in residue if ch.isalpha()]
    vowels = sum(1 for ch in letters if ch in _VOWELS)
    return TextQuality(
        chars=glyphs,
        cid_share=cid_tokens / glyphs,
        replacement_share=replacement / glyphs,
        mojibake_share=mojibake / glyphs,
        vowel_ratio=vowels / len(letters) if letters else 0.4,
        letters=len(letters),
    )
