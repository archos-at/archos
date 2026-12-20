from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass

from agent.observability.direct_trace import observed_span

from .design import DESIGN_DIR
from .design import DesignSystem
from .run import SKILLS_DIR
from .run import mounted_skill
from .runner_client import run_code

SAMPLE_SCRIPTS = {
    "pdf": "scripts/memo.js",
    "docx": "scripts/report.js",
    "xlsx": "scripts/room-schedule.js",
    "pptx": "scripts/deck.js",
}

MEDIA_TYPES = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
}

SAMPLE_TIMEOUT_MS = 60_000


class SampleFailed(Exception): ...


@dataclass(frozen=True)
class Sample:
    format: str
    name: str
    media_type: str
    body: bytes


def _made(files: dict[str, bytes], extension: str) -> tuple[str, bytes]:
    made = sorted(
        (path, body)
        for path, body in files.items()
        if path.endswith(f".{extension}") and not path.startswith((SKILLS_DIR, DESIGN_DIR))
    )
    if not made:
        raise SampleFailed(f"the sample script wrote no .{extension} file")
    return made[0]


async def make_sample(
    runner_url: str,
    fmt: str,
    design: DesignSystem,
    skill: dict[str, bytes],
    imports: Mapping[str, dict[str, bytes]] | None = None,
) -> Sample:
    script = skill.get(SAMPLE_SCRIPTS[fmt])
    if script is None:
        raise SampleFailed(f"the {fmt} skill holds no {SAMPLE_SCRIPTS[fmt]}")
    files = {**design.mounted(), **mounted_skill(fmt, skill)}
    for name, folder in (imports or {}).items():
        files.update(mounted_skill(name, folder))
    with observed_span("design-preview", metadata={"format": fmt, **design.trace()}) as recorder:
        result = await run_code(
            runner_url, script.decode("utf-8"), language="ts", files=files, timeout_ms=SAMPLE_TIMEOUT_MS
        )
        if result.status != "ok":
            recorder.finish({"status": result.status, "durationMs": result.duration_ms}, failed=result.stderr)
            raise SampleFailed(result.stderr or f"the sample run ended {result.status}")
        path, body = _made(result.files, fmt)
        recorder.finish({"status": "ok", "durationMs": result.duration_ms, "file": path, "bytes": len(body)})
    return Sample(format=fmt, name=path.rsplit("/", 1)[-1], media_type=MEDIA_TYPES[fmt], body=body)
