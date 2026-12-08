from __future__ import annotations

import re
from typing import Any

SIGNED_LINK = re.compile(
    r"https?://[^\s\"'<>()\[\]\\]+[?&](?:X-Amz-Signature|X-Amz-Credential|Signature|sig)=[^\s\"'<>()\[\]\\]*",
    re.IGNORECASE,
)

WITHHELD_LINK = "[signed download link withheld: name the document by its file name, the reader opens it there]"


def without_signed_links(text: str) -> tuple[str, int]:
    return SIGNED_LINK.subn(WITHHELD_LINK, text)


def structure_without_signed_links(value: Any) -> Any:
    if isinstance(value, str):
        return without_signed_links(value)[0]
    if isinstance(value, dict):
        return {key: structure_without_signed_links(item) for key, item in value.items()}
    if isinstance(value, list):
        return [structure_without_signed_links(item) for item in value]
    return value
