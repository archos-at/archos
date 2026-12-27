from __future__ import annotations

from deepagents.backends import StoreBackend
from langgraph.store.base import BaseStore

from agent.common.estate_paths import SCRATCH_ROOTS as SCRATCH_MOUNT_ROOTS

LARGE_RESULTS_ROOT = SCRATCH_MOUNT_ROOTS["results"]
HISTORY_ROOT = SCRATCH_MOUNT_ROOTS["history"]
SCRATCH_ROOTS = tuple(SCRATCH_MOUNT_ROOTS.values())


def scratch_namespace(conversation_id: str, root: str | None = None) -> tuple[str, ...]:
    base = ("conversation", conversation_id, "scratch")
    return (*base, root.strip("/")) if root else base


def scratch_backend(store: BaseStore, conversation_id: str, root: str) -> StoreBackend:
    namespace = scratch_namespace(conversation_id, root)
    return StoreBackend(store=store, namespace=lambda _runtime: namespace)


def scratch_root(path: str) -> str | None:
    return next((root for root in SCRATCH_ROOTS if path.startswith(root)), None)


def is_scratch_path(path: str) -> bool:
    return scratch_root(path) is not None


def _key(path: str, root: str) -> str:
    return "/" + path[len(root) :].lstrip("/")


async def write_scratch(store: BaseStore, conversation_id: str, path: str, text: str) -> str | None:
    root = scratch_root(path)
    if root is None:
        return f"{path} is not a scratch path"
    return (await scratch_backend(store, conversation_id, root).awrite(_key(path, root), text)).error


async def read_scratch(store: BaseStore, conversation_id: str, path: str) -> bytes | None:
    root = scratch_root(path)
    if root is None:
        return None
    [response] = await scratch_backend(store, conversation_id, root).adownload_files([_key(path, root)])
    return response.content if response.error is None else None


async def delete_conversation_scratch(store: BaseStore, conversation_id: str) -> int:
    dropped = 0
    while True:
        page = await store.asearch(scratch_namespace(conversation_id), limit=100)
        if not page:
            return dropped
        for item in page:
            await store.adelete(item.namespace, item.key)
            dropped += 1
