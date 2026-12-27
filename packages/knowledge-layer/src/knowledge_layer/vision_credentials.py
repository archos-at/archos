from __future__ import annotations

import logging
import os
from dataclasses import replace
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from agent.common.credential_resolution import ResolvedCredential

logger = logging.getLogger(__name__)

DEFAULT_VLM_MODEL = os.environ.get("VLM_MODEL", "openai/gpt-6-luna")
DEFAULT_VLM_BASE_URL = os.environ.get("VLM_BASE_URL", "https://openrouter.ai/api/v1")


def resolve_vlm_credential(organization_id: str | None = None) -> ResolvedCredential:
    from agent.common.credential_resolution import resolve_llm_credential

    return resolve_llm_credential(
        primary_env="VLM_API_KEY",
        default_base_url=DEFAULT_VLM_BASE_URL,
        default_model=DEFAULT_VLM_MODEL,
        base_url_env="VLM_BASE_URL",
        model_env="VLM_MODEL",
        organization_id=organization_id,
    )


def resolve_office_vlm_credential(organization_id: str | None) -> ResolvedCredential:
    credential = resolve_vlm_credential(organization_id)
    if not organization_id:
        return credential
    try:
        from agent.common.model_overrides import AgentGroup
        from agent.common.model_overrides import resolve_org_model_overrides

        override = resolve_org_model_overrides(organization_id).get(AgentGroup.VISION.value)
    except Exception:  # noqa: BLE001 - model selection must never take a look or a comparison down
        logger.warning("The office's vision model could not be read; using the default", exc_info=True)
        return credential
    return replace(credential, model=override) if override else credential


def resolve_vlm_api_key() -> str:
    return resolve_vlm_credential(organization_id=None).api_key


def vlm_configured() -> bool:
    return bool(resolve_vlm_api_key())
