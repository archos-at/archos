from __future__ import annotations

DEEP_THREAD_SUFFIX = ":deep"


def deep_thread_id(thread_id: str) -> str:
    return thread_id if thread_id.endswith(DEEP_THREAD_SUFFIX) else f"{thread_id}{DEEP_THREAD_SUFFIX}"
