from __future__ import annotations

import contextlib
import hashlib
import json
from collections.abc import Callable
from dataclasses import dataclass
from dataclasses import field
from datetime import date
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock
from unittest.mock import patch

import httpx

FIXTURES = Path(__file__).resolve().parents[5] / "tests" / "fixtures" / "law_lookup"
UPSTREAM = FIXTURES / "upstream.json"
RECORDED_ON = date(2026, 12, 16)

TOOL_NAME = "law_lookup"


@dataclass(frozen=True)
class Case:
    id: str
    args: dict[str, Any]


@dataclass
class Upstream:
    responses: dict[str, dict[str, str]]
    requested: list[str] = field(default_factory=list)
    record: Callable[[str], dict[str, str] | None] | None = None

    @classmethod
    def load(cls) -> Upstream:
        data = json.loads(UPSTREAM.read_text(encoding="utf-8")) if UPSTREAM.exists() else {}
        return cls(responses=data.get("responses", {}))

    def transport(self) -> httpx.MockTransport:
        def handler(request: httpx.Request) -> httpx.Response:
            url = str(request.url)
            self.requested.append(url)
            response = self.responses.get(url)
            if response is None and self.record is not None:
                response = self.record(url)
                if response is not None:
                    self.responses[url] = response
            if response is None:
                return httpx.Response(404, text=f"not recorded: {url}")
            return httpx.Response(
                int(response.get("status", "200")),
                headers={"content-type": response["content_type"]},
                content=response["body"].encode("utf-8"),
            )

        return httpx.MockTransport(handler)


@dataclass(frozen=True)
class Result:
    output: str
    requested: tuple[str, ...]
    records: tuple[tuple, ...] = ()

    def as_json(self) -> dict[str, Any]:
        return {"requested": list(self.requested), "output": self.output}


@contextlib.contextmanager
def _capturing_hits(module: str):
    from agent.common import grounding_block

    seen: list[tuple] = []

    def _render(block):
        seen.extend((hit.citation_key, hit.public_url, hit.revision, hit.work_id, hit.edition_id) for hit in block.hits)
        return grounding_block.render_grounding_block(block)

    with patch(f"{module}.render_grounding_block", _render):
        yield seen


def _reset_shared_cache() -> None:
    from agent.common.cache import reset_local_store

    reset_local_store()


RELEASED_KEY = "at-ris-ogd"


def released_record() -> dict[str, Any]:
    from public_sources.source import get_source

    raw = get_source("at-ris").model_dump(mode="json", exclude_none=True)
    raw.pop("fixtures")
    return {**raw, "id": RELEASED_KEY}


@contextlib.contextmanager
def _turn_carrying(record: dict[str, Any] | None, uses: tuple = ()):
    from agent.common.knowledge_context import KnowledgeContext
    from agent.common.knowledge_context import LawSource as TurnSource
    from agent.common.knowledge_context import get_turn_knowledge_context
    from agent.common.knowledge_context import set_turn_knowledge_context

    previous = get_turn_knowledge_context()
    if record is not None:
        revision = hashlib.sha256(json.dumps(record, sort_keys=True).encode()).hexdigest()[:16]
        country = record["territory"][:2]
        source = TurnSource(key=record["id"], revision_id=revision, country=country, config=record)
        set_turn_knowledge_context(
            KnowledgeContext(
                gate="core",
                site_country=country,
                uses=uses,
                sources=(source,),
                retrieval_countries=frozenset({country}),
            )
        )
    try:
        yield
    finally:
        set_turn_knowledge_context(previous)


async def run_law_lookup_from_turn(case: Case, upstream: Upstream) -> Result:
    return await run_law_lookup(case, upstream, turn_record=released_record())


async def run_law_lookup(
    case: Case, upstream: Upstream, turn_record: dict[str, Any] | None = None, uses: tuple = ()
) -> Result:
    from agent.knowledge.law_lookup import LawLookupToolConfig
    from agent.knowledge.law_lookup import law_lookup
    from agent.knowledge.law_lookup.client import SourceClient
    from nat.builder.function import LambdaFunction  # noqa: TID251

    config = LawLookupToolConfig(source="at-ris", tool_name=TOOL_NAME, ingest_into_knowledge=False)
    transport = upstream.transport()

    def _client(law, **kwargs):
        return SourceClient(law, **kwargs, transport=transport, max_retries=1)

    _reset_shared_cache()
    upstream.requested.clear()
    with contextlib.ExitStack() as stack:
        stack.enter_context(patch("agent.knowledge.law_lookup.tool.SourceClient", _client))
        stack.enter_context(patch("agent.knowledge.law_lookup.candidates.today", lambda: RECORDED_ON))
        stack.enter_context(_turn_carrying(turn_record, uses))
        records = stack.enter_context(_capturing_hits("agent.knowledge.law_lookup.render"))
        async with law_lookup(config, MagicMock()) as info:
            fn = LambdaFunction.from_info(config=_probe_config(), info=info)
            output = await fn.ainvoke(case.args, to_type=str)
    return Result(output=output, requested=tuple(upstream.requested), records=tuple(records))


def _probe_config():
    from nat.plugin_api import FunctionBaseConfig

    class _Probe(FunctionBaseConfig, name="law_lookup_parity_probe"):
        pass

    return _Probe()
