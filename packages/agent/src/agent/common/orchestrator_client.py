from __future__ import annotations

import logging
import threading
from collections.abc import Callable
from collections.abc import Sequence
from concurrent.futures import ThreadPoolExecutor
from typing import TYPE_CHECKING
from typing import Any

from .boot_retry import retry_connection
from .task_failures import TaskFailure
from .task_failures import TransientTaskError
from .task_failures import classify

if TYPE_CHECKING:
    from hatchet_sdk import Hatchet


logger = logging.getLogger(__name__)

_lock = threading.Lock()
_client: Hatchet | None = None
_worker_name: str | None = None

REST_TIMEOUT_SECONDS = 15.0
_rest_pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix="orchestrator-rest")


def client() -> Hatchet:
    global _client
    with _lock:
        if _client is None:
            from hatchet_sdk import Hatchet

            _client = Hatchet()
        return _client


def reset_for_tests(fake: Hatchet | None = None) -> None:
    global _client, _worker_name
    with _lock:
        _client = fake
        _worker_name = None


def register_workflows(workflows: Sequence[Any]) -> None:
    admin = client()._client.admin
    for workflow in workflows:
        proto = workflow.to_proto()
        _refuse_tenant_limit_over_several_tasks(proto)
        retry_connection(
            lambda proto=proto: admin.put_workflow(proto),
            what=f"Hatchet registration of {workflow.name}",
        )


def _refuse_tenant_limit_over_several_tasks(proto: Any) -> None:
    limits = [limit.name for limit in proto.concurrency_arr if limit.is_tenant_scoped]
    if limits and (len(proto.tasks) > 1 or proto.HasField("on_failure_task")):
        raise ValueError(
            f"{proto.name}: the engine refuses the tenant-scoped limit {limits} on a workflow with several tasks. "
            "Pass it as concurrency=[...] of the task that does the work."
        )


def start_worker(
    name: str, workflows: Sequence[Any], *, before_start: Callable[[], Any] = lambda: None, **options: Any
) -> None:
    global _worker_name
    with _lock:
        if _worker_name is not None:
            raise RuntimeError(
                f"this process already runs the Hatchet worker {_worker_name}; only the last one built drains. "
                f"Add its workflows to that worker, or start {name} in its own process."
            )
        _worker_name = name
    register_workflows(workflows)
    worker = client().worker(name, workflows=list(workflows), **options)
    before_start()
    worker.start()


def within_rest_timeout[T](call: Callable[[], T], timeout: float = REST_TIMEOUT_SECONDS) -> T:
    return _rest_pool.submit(call).result(timeout=timeout)


def task_error(failure: TaskFailure, *, retry: bool) -> Exception:
    if retry:
        return TransientTaskError(failure.text)
    from hatchet_sdk import NonRetryableException

    return NonRetryableException(failure.text)


def sanitized(what: str, error: BaseException, *, retry: bool = True, final: bool = True) -> Exception:
    failure = classify(error)
    if retry and not final:
        logger.warning("%s failed on Hatchet and is tried again: %s", what, failure.text)
    else:
        logger.error("%s failed on Hatchet: %s", what, failure.text, exc_info=error)
    return task_error(failure, retry=retry)
