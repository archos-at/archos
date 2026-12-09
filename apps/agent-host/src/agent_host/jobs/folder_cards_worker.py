from __future__ import annotations

import asyncio
import contextlib
import logging
import os
import time
from collections.abc import AsyncIterator

from knowledge_layer import after_read

from agent.common.data_flow_register import assert_no_latent_vendor
from agent.common.logging_utils import suppress_noisy_dependency_logs
from agent.common.residency import assert_residency
from agent.knowledge.folder_cards import workflow
from agent.knowledge.leader_lock import require_direct_dsns

from . import lease_policy

logger = logging.getLogger(__name__)

_LIVENESS_EVERY_SECONDS = 15


@contextlib.asynccontextmanager
async def knowledge_lifespan() -> AsyncIterator[None]:
    from agent.knowledge.factory import get_active_ingestor
    from agent.knowledge.factory import get_active_retriever
    from agent.observability import boot_timing
    from agent.observability import ensure_registered as register_telemetry
    from agent.observability.boot_timing import BootClock
    from nat.builder.workflow_builder import WorkflowBuilder
    from nat.runtime.loader import load_config

    config_file = os.environ.get("CONFIG_FILE") or os.environ.get("NAT_CONFIG_FILE")
    if not config_file:
        raise RuntimeError("CONFIG_FILE names no agent config, so the folder-cards worker has no knowledge layer")
    register_telemetry()
    clock = BootClock("folder-cards-worker")
    with clock.phase("load_config"):
        config = load_config(config_file)
    building = time.monotonic()
    async with WorkflowBuilder.from_config(config=config):
        clock.record("workflow_build", time.monotonic() - building)
        if get_active_ingestor() is None or get_active_retriever() is None:
            raise RuntimeError(f"{config_file} activates no knowledge layer for the folder cards")
        clock.ready()
        boot_timing.flush()
        stop = asyncio.Event()
        liveness = asyncio.create_task(_liveness(stop), name="liveness")
        try:
            yield
        finally:
            stop.set()
            await asyncio.gather(liveness, return_exceptions=True)


async def _liveness(stop: asyncio.Event) -> None:
    liveness = os.environ.get("WORKER_LIVENESS_FILE", "/tmp/folder-cards-worker.alive")
    while not stop.is_set():
        lease_policy.touch_liveness(liveness)
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(stop.wait(), timeout=_LIVENESS_EVERY_SECONDS)


def main() -> None:
    logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"))
    suppress_noisy_dependency_logs()
    require_direct_dsns(listen=False)
    assert_no_latent_vendor()
    assert_residency()
    workflow.serve(knowledge_lifespan, also=after_read.workflows())


if __name__ == "__main__":
    main()
