from __future__ import annotations

import re

from pydantic import ValidationError

from agent.common.log_redaction import scrub_presigned_urls

_PYDANTIC_DOCS_HOST = "errors.pydantic.dev"

_MAX_INPUT_CHARS = 60

_MAX_DETAIL_CHARS = 400

_SECRET_RE = re.compile(r"(?i)\bbearer\s+[A-Za-z0-9._~+/-]+=*|\bsk-[A-Za-z0-9_-]{16,}")

SECRET_REDACTED = "<secret-redacted>"


FAILURE_IS_NOT_A_FACT = (
    "The tool failed, which says nothing about the work. If you were looking something up, you may get it another "
    "way. If you were changing something, it may have happened all the same: read the current state, and do not do "
    "it again by another route. Never repeat this text, a tool name, an id or an address to the person; tell them "
    "in plain words what could not be done or checked."
)


class ReportedFailure(Exception):
    pass


def render_tool_error(exc: Exception) -> str:
    if isinstance(exc, ReportedFailure):
        return str(exc)
    validation = _validation_error(exc)
    if validation is None:
        return f"Error: {render_error_detail(exc)}. {FAILURE_IS_NOT_A_FACT}"
    from agent.common.retired_calls import retired_hints

    extra = [str(e["loc"][-1]) for e in validation.errors() if e.get("type") == "extra_forbidden" and e.get("loc")]
    instead = "".join(f" Instead: {hint}." for hint in retired_hints(extra))
    return f"Error: the call was rejected. {render_error_detail(exc)}.{instead} Fix the arguments and call again."


def render_error_detail(exc: BaseException) -> str:
    validation = _validation_error(exc)
    if validation is None:
        message = _shown_message(str(exc))
        return f"{type(exc).__name__}: {message}" if message else type(exc).__name__
    return "; ".join(_clauses(validation)) or "the arguments did not match the tool's schema"


def _shown_message(text: str) -> str:
    shown = _SECRET_RE.sub(SECRET_REDACTED, scrub_presigned_urls(_without_pydantic_links(text)))
    return shown if len(shown) <= _MAX_DETAIL_CHARS else f"{shown[:_MAX_DETAIL_CHARS].rstrip()} …"


def is_argument_rejection(exc: BaseException) -> bool:
    return _validation_error(exc) is not None


def _validation_error(exc: BaseException) -> ValidationError | None:
    if isinstance(exc, ValidationError):
        return exc
    source = getattr(exc, "source", None)
    return source if isinstance(source, ValidationError) else None


def _clauses(exc: ValidationError) -> list[str]:
    clauses: list[str] = []
    for error in exc.errors():
        location = ".".join(str(part) for part in error.get("loc", ()))
        problem = f"{error.get('msg', 'invalid')}{_got(error.get('input'))}"
        clauses.append(f"{location}: {problem}" if location else problem)
    return clauses


def _got(value: object) -> str:
    if value is None or not isinstance(value, (str, int, float, bool)):
        return ""
    shown = repr(value)
    return f" (got {shown})" if len(shown) <= _MAX_INPUT_CHARS else ""


def _without_pydantic_links(text: str) -> str:
    kept = [line for line in text.splitlines() if _PYDANTIC_DOCS_HOST not in line]
    return " ".join(line.strip() for line in kept if line.strip())
