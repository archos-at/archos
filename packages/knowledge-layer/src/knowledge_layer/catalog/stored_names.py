import re

_TMP_UPLOAD_PREFIX = re.compile(r"^tmp.{8}_")


def _stored_name_matches(requested: str, stored: str) -> bool:
    from urllib.parse import unquote

    stripped = _TMP_UPLOAD_PREFIX.sub("", stored or "")
    return requested in (stripped, unquote(stripped))
