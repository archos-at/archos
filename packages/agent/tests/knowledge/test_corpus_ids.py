from __future__ import annotations

from agent import corpus_store
from agent import oib_sync


def test_a_file_of_the_base_corpus_has_the_ids_the_workspace_gives_it() -> None:
    assert oib_sync.document_id("richtlinie.pdf") == "039b8c41-44f9-55f9-8b4c-95011d9a4970"
    assert corpus_store.file_id_of("richtlinie.pdf", "ab12") == "0bf55662-eea4-5cdc-a3ca-c6098dba38e3"
