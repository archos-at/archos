from __future__ import annotations

import logging
import threading
import time
from datetime import UTC
from datetime import datetime
from pathlib import Path

from agent.common import norm_registry
from agent.common.db_utils import ensure_schema
from agent.common.db_utils import redact_db_url
from agent.common.norm_registry import NormsFile
from agent.knowledge.document_metadata_store import DocumentMetadataStore

logger = logging.getLogger(__name__)

DEFAULT_COUNTRY = "at"

NORM_STORE_CACHE_TTL_SECONDS = 30


class NormStoreUnavailable(RuntimeError): ...


class NormRegistryStore:
    _cache_lock = threading.Lock()
    _tables_initialized: set[str] = set()

    def __init__(self, db_url: str):
        self.db_url = db_url
        self._sync_engine = DocumentMetadataStore._get_or_create_sync_engine(db_url)
        self._ensure_table_sync()
        self._get_cache: dict[str, tuple[tuple[NormsFile | None, int], float]] = {}
        self._get_cache_lock = threading.Lock()
        logger.info("NormRegistryStore initialized: %s", redact_db_url(db_url))

    def _ensure_table_sync(self):
        with NormRegistryStore._cache_lock:
            if self.db_url in NormRegistryStore._tables_initialized:
                return

            ensure_schema(self._sync_engine, "norm_registry", self._create_table)
            self._rewrite_legacy_keys()
            NormRegistryStore._tables_initialized.add(self.db_url)

    _LEGACY_STORED_KEYS = ('"gesetzesnummer"', '"bundesland"')

    def _rewrite_legacy_keys(self) -> None:
        from sqlalchemy import text

        try:
            with self._sync_engine.begin() as conn:
                rows = conn.execute(text("SELECT country, data FROM norm_registry")).fetchall()
                for country, data in rows:
                    if not any(key in data for key in self._LEGACY_STORED_KEYS):
                        continue
                    rewritten = NormsFile.model_validate_json(data).model_dump_json()
                    conn.execute(
                        text("UPDATE norm_registry SET data = :data WHERE country = :country"),
                        {"data": rewritten, "country": country},
                    )
                    logger.info("norm_registry: rewrote legacy keys for %s", country)
        except Exception:
            logger.warning("norm_registry: legacy key rewrite skipped", exc_info=True)

    def _create_table(self, conn) -> None:
        from sqlalchemy import Column
        from sqlalchemy import DateTime
        from sqlalchemy import Integer
        from sqlalchemy import MetaData
        from sqlalchemy import String
        from sqlalchemy import Table
        from sqlalchemy import Text
        from sqlalchemy import inspect

        if inspect(conn).has_table("norm_registry"):
            return
        metadata = MetaData()
        Table(
            "norm_registry",
            metadata,
            Column("country", String(8), primary_key=True),
            Column("data", Text, nullable=False),
            Column("version", Integer, nullable=False),
            Column("updated_at", DateTime),
        )
        metadata.create_all(conn)
        logger.info("Created norm_registry table in %s", redact_db_url(self.db_url))

    def get(self, country: str = DEFAULT_COUNTRY) -> tuple[NormsFile | None, int]:
        from sqlalchemy import text

        try:
            with self._sync_engine.connect() as conn:
                row = conn.execute(
                    text("SELECT data, version FROM norm_registry WHERE country = :country"),
                    {"country": country},
                ).fetchone()
        except Exception as e:
            logger.warning("Failed to read norm_registry for %s: %s", country, e)
            return (None, 0)

        if row is None:
            return (None, 0)

        data, version = row[0], row[1]
        try:
            norms_file = NormsFile.model_validate_json(data)
        except Exception as e:
            logger.warning("Corrupted norm_registry row for %s (%s) — treating as empty", country, e)
            return (None, 0)
        return (norms_file, int(version))

    def get_cached(self, country: str = DEFAULT_COUNTRY) -> tuple[NormsFile | None, int]:
        now = time.monotonic()
        with self._get_cache_lock:
            cached = self._get_cache.get(country)
            if cached is not None and now - cached[1] < NORM_STORE_CACHE_TTL_SECONDS:
                return cached[0]
        result = self.get(country)
        with self._get_cache_lock:
            self._get_cache[country] = (result, time.monotonic())
        return result

    def put(
        self,
        norms_file: NormsFile,
        country: str = DEFAULT_COUNTRY,
        expected_version: int | None = None,
    ) -> int | None:
        from sqlalchemy import text

        payload = norms_file.model_dump_json()
        now = datetime.now(UTC)
        is_postgres = self.db_url.startswith("postgres")

        try:
            with self._sync_engine.begin() as conn:
                row = conn.execute(
                    text("SELECT version FROM norm_registry WHERE country = :country"),
                    {"country": country},
                ).fetchone()
                current = int(row[0]) if row is not None else 0

                if expected_version is not None and expected_version != current:
                    return None

                new_version = current + 1
                params = {
                    "country": country,
                    "data": payload,
                    "version": new_version,
                    "updated_at": now,
                }
                if row is not None:
                    conn.execute(
                        text(
                            "UPDATE norm_registry SET data = :data, version = :version, "
                            "updated_at = :updated_at WHERE country = :country"
                        ),
                        params,
                    )
                elif is_postgres:
                    conn.execute(
                        text(
                            "INSERT INTO norm_registry (country, data, version, updated_at) "
                            "VALUES (:country, :data, :version, :updated_at) "
                            "ON CONFLICT (country) DO UPDATE SET "
                            "data = EXCLUDED.data, version = EXCLUDED.version, updated_at = EXCLUDED.updated_at"
                        ),
                        params,
                    )
                else:
                    conn.execute(
                        text(
                            "INSERT INTO norm_registry (country, data, version, updated_at) "
                            "VALUES (:country, :data, :version, :updated_at)"
                        ),
                        params,
                    )
            with self._get_cache_lock:
                self._get_cache[country] = ((norms_file, new_version), time.monotonic())
            return new_version
        except Exception as e:
            logger.warning("Failed to write norm_registry for %s: %s", country, e)
            raise NormStoreUnavailable(f"The norm registry of '{country}' could not be written") from e

    def seed_from_yaml_if_empty(self, country: str = DEFAULT_COUNTRY) -> bool:
        existing, _ = self.get(country)
        seed_file = next(
            (path for path in norm_registry.registry_yaml_files() if path.parent.name == country),
            None,
        )
        norms_file = _read_seed(seed_file, country)
        if norms_file is None:
            return False
        if existing is not None:
            _warn_of_unused_entries(existing, norms_file, seed_file)
            return False

        try:
            new_version = self.put(norms_file, country=country, expected_version=0)
        except NormStoreUnavailable:
            return False
        if new_version is None:
            return False
        logger.info("Seeded norm_registry for '%s' from %s (version %d)", country, seed_file, new_version)
        return True

    def clear_cache(self) -> None:
        with self._get_cache_lock:
            self._get_cache.clear()

    @classmethod
    def dispose_all_engines(cls):
        with cls._cache_lock:
            for db_url in cls._tables_initialized:
                DocumentMetadataStore.dispose_engine(db_url)
            cls._tables_initialized.clear()


def _read_seed(seed_file: Path | None, country: str) -> NormsFile | None:
    import yaml

    if seed_file is None:
        logger.warning("No YAML seed for country '%s'", country)
        return None
    try:
        return NormsFile.model_validate(yaml.safe_load(seed_file.read_text(encoding="utf-8")))
    except Exception as e:
        logger.warning("Failed to parse norm seed %s (%s)", seed_file, e)
        return None


def _warn_of_unused_entries(stored: NormsFile, seed: NormsFile, seed_file: Path) -> None:
    held = {entry.id for entry in stored.entries}
    unused = [entry.id for entry in seed.entries if entry.id not in held]
    if unused:
        logger.warning(
            "%s lists norms the store does not hold, and the store is what is read: %s. Add them through "
            "/api/platform/norms, or delete the norm_registry row of a database you created to seed it again",
            seed_file,
            ", ".join(unused),
        )


_norm_store: NormRegistryStore | None = None


def get_norm_store() -> NormRegistryStore | None:
    return _norm_store


def configure_norm_store(db_url: str) -> NormRegistryStore | None:
    global _norm_store

    try:
        store = NormRegistryStore(db_url)
        store.seed_from_yaml_if_empty()
    except Exception as e:
        logger.warning("Failed to configure norm store (%s) — falling back to YAML seed", e)
        return None

    def _loader() -> NormsFile | None:
        try:
            return store.get_cached()[0]
        except Exception:  # noqa: BLE001 — the registry loader must never raise
            logger.warning("norm store loader failed — falling back to YAML seed", exc_info=True)
            return None

    norm_registry.set_db_loader(_loader, cache_reset=store.clear_cache)
    _norm_store = store
    logger.info("Norm store configured: %s", redact_db_url(db_url))
    return store
