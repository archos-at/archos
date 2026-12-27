from __future__ import annotations

import logging
import os
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

import httpx

from agent.common import provider_limiter
from agent.common.cost_tracking import record_completion_usage
from agent.common.credential_resolution import ResolvedCredential
from agent.common.credential_resolution import read_api_key_env
from agent.common.credential_resolution import resolve_llm_credential
from agent.common.llm_credentials import OrgCredentialUnavailable
from agent.common.openrouter import DataPolicy
from agent.common.openrouter import limited_async_http_client
from agent.observability.direct_trace import failure_message
from agent.observability.direct_trace import observed_generation

from ._llm_json import extract_json_object
from ._llm_json import message_content

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class LlmEnv:
    model: str
    base_url: str
    key_name: str
    openrouter_model: str = "openai/gpt-6-luna"


SUMMARY_LLM = LlmEnv("SUMMARY_LLM_MODEL", "SUMMARY_LLM_BASE_URL", "SUMMARY_LLM_API_KEY")
CONSISTENCY_LLM = LlmEnv("CONSISTENCY_LLM_MODEL", "CONSISTENCY_LLM_BASE_URL", "CONSISTENCY_LLM_API_KEY")
SKILL_REVIEW_LLM = LlmEnv("SKILL_REVIEW_LLM_MODEL", "SKILL_REVIEW_LLM_BASE_URL", "SKILL_REVIEW_LLM_API_KEY")
SOURCE_READER_LLM = LlmEnv(
    "SOURCE_READER_LLM_MODEL", "SOURCE_READER_LLM_BASE_URL", "SOURCE_READER_LLM_API_KEY", "openai/gpt-6-sol"
)


@dataclass(frozen=True)
class Completion:
    content: str | None = None
    finish_reason: str | None = None
    error: str | None = None
    trace_id: str | None = None


@dataclass(frozen=True)
class JsonAnswer:
    data: dict[str, Any] | None = None
    error: str | None = None
    trace_id: str | None = None


def llm_settings(
    organization_id: str | None = None, *, env: LlmEnv = SUMMARY_LLM, data_policy: DataPolicy | None = None
) -> ResolvedCredential:
    openrouter_key = read_api_key_env("OPENROUTER_API_KEY")
    default_model = env.openrouter_model if openrouter_key else "gpt-4o-mini"
    default_base = "https://openrouter.ai/api/v1" if openrouter_key else "https://api.openai.com/v1"

    base_url = os.getenv(env.base_url, os.getenv("LLM_BASE_URL", default_base))
    model = os.getenv(env.model, os.getenv("LLM_MODEL", default_model))
    try:
        cred = resolve_llm_credential(
            primary_env=env.key_name,
            fallback_envs=("LLM_API_KEY", "OPENROUTER_API_KEY"),
            default_base_url=base_url,
            default_model=model,
            organization_id=organization_id,
            data_policy=data_policy,
        )
    except OrgCredentialUnavailable as exc:
        logger.warning("No model call for this organization: %s", exc)
        return ResolvedCredential(api_key="", base_url=base_url, model=model, source="unavailable")
    if not cred.api_key:
        logger.warning("No model API key (BYOK / %s / LLM_API_KEY / OPENROUTER_API_KEY)", env.key_name)
    return cred


def usage_role(trace: str) -> str:
    return trace.replace("-", "_").replace(".", "_")


async def complete(
    cred: ResolvedCredential,
    payload: dict[str, Any],
    *,
    trace: str,
    cls: str = provider_limiter.INTERACTIVE,
    timeout: float = 30.0,
    session_id: str | None = None,
    metadata: Mapping[str, Any] | None = None,
) -> Completion:
    body = cred.request_body(payload)
    headers = {"Content-Type": "application/json", "Authorization": f"Bearer {cred.api_key}"}
    trace_id: str | None = None
    try:
        async with (
            observed_generation(
                trace, model=cred.model, messages=body.get("messages"), session_id=session_id, metadata=metadata
            ) as generation,
            limited_async_http_client(cls=cls, timeout=timeout) as client,
        ):
            trace_id = generation.trace_id
            response = await client.post(f"{cred.base_url}/chat/completions", json=body, headers=headers)
            response.raise_for_status()
            data = response.json()
            generation.finish(data)
            record_completion_usage(
                data, role=usage_role(trace), requested_model=cred.model, is_byok=cred.source == "byok"
            )
        content, finish_reason = message_content(data)
    except httpx.HTTPError as exc:
        logger.warning("%s: the model call failed: %s", trace, failure_message(exc))
        return Completion(error="llm_request_failed", trace_id=trace_id)
    except ValueError:
        logger.warning("%s: the model's reply had an unexpected shape", trace)
        return Completion(error="llm_response_malformed", trace_id=trace_id)
    except Exception:
        logger.exception("%s: unexpected error calling the model", trace)
        return Completion(error="llm_request_failed", trace_id=trace_id)
    return Completion(content=content, finish_reason=finish_reason, trace_id=trace_id)


async def complete_json(cred: ResolvedCredential, payload: dict[str, Any], *, trace: str, **call: Any) -> JsonAnswer:
    answer = await complete(cred, payload, trace=trace, **call)
    if answer.error:
        return JsonAnswer(error=answer.error, trace_id=answer.trace_id)
    try:
        return JsonAnswer(data=extract_json_object(answer.content), trace_id=answer.trace_id)
    except ValueError:
        logger.warning(
            "%s: the model did not return usable JSON (finish_reason=%s, %d chars)",
            trace,
            answer.finish_reason,
            len(answer.content or ""),
        )
        return JsonAnswer(error="llm_response_malformed", trace_id=answer.trace_id)
