from __future__ import annotations

import pytest
from sqlalchemy import create_engine
from sqlalchemy import text

from agent.common import norm_registry
from agent.common.norm_registry import NormEntry
from agent.common.norm_registry import NormsFile
from agent.knowledge.norm_store import NormRegistryStore
from agent.knowledge.norm_store import NormStoreUnavailable


@pytest.fixture
def db_url(tmp_path):
    return f"sqlite:///{tmp_path / 'norms.db'}"


@pytest.fixture
def store(db_url):
    store = NormRegistryStore(db_url)
    yield store
    NormRegistryStore.dispose_all_engines()


@pytest.fixture(autouse=True)
def _clear_registry_state():
    yield
    norm_registry.set_db_loader(None)
    norm_registry.reset_registry_cache()


def _sample_norms_file() -> NormsFile:
    return NormsFile(
        version=1,
        entries=[
            NormEntry(
                id="test-fed",
                title="Test Federal Law",
                short="TFL",
                rank="federal_law",
                application="BrKons",
                document_number="NOR12345678",
            )
        ],
    )


def _refuse_writes(store: NormRegistryStore) -> None:
    with store._sync_engine.begin() as conn:
        conn.exec_driver_sql(
            "CREATE TRIGGER refuse BEFORE INSERT ON norm_registry BEGIN SELECT RAISE(ABORT, 'refused'); END"
        )


def test_seed_from_yaml_if_empty_seeds_then_idempotent(store):
    assert store.seed_from_yaml_if_empty() is True
    norms_file, version = store.get()
    assert norms_file is not None
    assert version == 1
    assert norms_file.entries  # YAML seed has real entries
    assert store.seed_from_yaml_if_empty() is False
    _, version_again = store.get()
    assert version_again == 1


def test_a_seed_entry_the_store_does_not_hold_is_named_at_boot(store, caplog):
    store.put(_sample_norms_file())

    assert store.seed_from_yaml_if_empty() is False

    assert "bo-wien" in caplog.text and "/api/platform/norms" in caplog.text


def test_a_store_that_holds_every_seed_entry_boots_quietly(store, caplog):
    store.seed_from_yaml_if_empty()
    caplog.clear()
    store.seed_from_yaml_if_empty()

    assert "does not hold" not in caplog.text


def test_a_stored_registry_this_release_cannot_read_is_not_seeded_over(store):
    store.put(_sample_norms_file())
    with store._sync_engine.begin() as conn:
        conn.execute(text("UPDATE norm_registry SET data = replace(data, 'federal_law', 'rank_of_a_later_release')"))

    assert store.seed_from_yaml_if_empty() is False

    with store._sync_engine.connect() as conn:
        data, version = conn.execute(text("SELECT data, version FROM norm_registry")).one()
    assert version == 1 and "rank_of_a_later_release" in data


def test_a_registry_that_could_not_be_read_at_boot_is_not_seeded_over(store, monkeypatch):
    store.put(_sample_norms_file())
    monkeypatch.setattr(store, "get", lambda country: (None, 0))

    assert store.seed_from_yaml_if_empty() is False

    monkeypatch.undo()
    norms_file, version = store.get()
    assert version == 1
    assert [entry.id for entry in norms_file.entries] == ["test-fed"]


def test_a_write_the_database_refused_is_not_a_version_conflict(store):
    _refuse_writes(store)

    with pytest.raises(NormStoreUnavailable):
        store.put(_sample_norms_file())
    assert store.seed_from_yaml_if_empty() is False


def test_put_get_roundtrip_and_version_increment(store):
    norms = _sample_norms_file()
    v1 = store.put(norms)
    assert v1 == 1
    got, version = store.get()
    assert version == 1
    assert got is not None
    assert [e.id for e in got.entries] == ["test-fed"]

    v2 = store.put(norms, expected_version=1)
    assert v2 == 2
    _, version2 = store.get()
    assert version2 == 2


def test_put_version_conflict_returns_none(store):
    store.put(_sample_norms_file())  # -> version 1
    assert store.put(_sample_norms_file(), expected_version=0) is None
    _, version = store.get()
    assert version == 1


def test_corrupted_json_row_fails_open(store, db_url):
    engine = create_engine(db_url.replace("+aiosqlite", ""))
    with engine.begin() as conn:
        conn.execute(
            text("INSERT INTO norm_registry (country, data, version, updated_at) VALUES ('at', 'not-json', 5, NULL)")
        )
    engine.dispose()
    assert store.get() == (None, 0)


def test_configure_registers_loader_and_falls_back_to_yaml(db_url):
    from agent.knowledge import norm_store

    try:
        store = norm_store.configure_norm_store(db_url)
        assert store is not None
        assert norm_store.get_norm_store() is store

        custom = NormsFile(
            entries=[
                NormEntry(
                    id="only-in-store",
                    title="Store Only",
                    short="SO",
                    rank="federal_law",
                    application="BrKons",
                    document_number="NOR99999999",
                )
            ]
        )
        store.put(custom, expected_version=1)  # seed wrote version 1
        norm_registry.reset_registry_cache()

        registry = norm_registry.load_registry()
        assert registry is not None
        assert any(e.id == "only-in-store" for e in registry.entries)

        engine = create_engine(db_url.replace("+aiosqlite", ""))
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM norm_registry WHERE country = 'at'"))
        engine.dispose()
        norm_registry.reset_registry_cache()

        fallback = norm_registry.load_registry()
        assert fallback is not None
        assert not any(e.id == "only-in-store" for e in fallback.entries)
        assert fallback.entries  # YAML seed present
    finally:
        norm_store._norm_store = None
        NormRegistryStore.dispose_all_engines()


def test_a_row_stored_with_german_keys_is_rewritten_in_place(store, db_url):
    legacy = (
        '{"entries": [{"id": "bo-wien", "title": "BO", "short": "BO", "rank": "state_law", "bundesland": "Wien",'
        ' "verify": {"title_query": "Bauordnung", "gesetzesnummer": "20000006"}}]}'
    )
    engine = create_engine(db_url)
    with engine.begin() as conn:
        conn.execute(
            text("INSERT INTO norm_registry (country, data, version) VALUES ('at', :data, 4)"), {"data": legacy}
        )
    store._rewrite_legacy_keys()
    with engine.connect() as conn:
        data, version = conn.execute(text("SELECT data, version FROM norm_registry")).fetchone()
    assert "gesetzesnummer" not in data and "bundesland" not in data
    assert '"statute_number":"20000006"' in data and '"federal_state":"Wien"' in data
    assert version == 4
    norms_file, _ = store.get("at")
    assert norms_file.entries[0].verify.statute_number == "20000006"
