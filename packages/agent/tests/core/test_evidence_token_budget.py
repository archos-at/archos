from __future__ import annotations

from langgraph.store.memory import InMemoryStore

from agent.core.deep.backend import chat_backend
from agent.tools.documents.tools import chat_filesystem


def _own_file_tools() -> list:
    return list(chat_filesystem(chat_backend(InMemoryStore()), evict_tokens=20_000).tools)


def test_the_chat_binds_only_the_verbs_of_its_own_files():
    names = sorted(tool.name for tool in _own_file_tools())
    assert names == sorted(["ls", "glob", "grep", "read_file", "write_file", "edit_file"])
