from __future__ import annotations

import threading
from typing import Any

from agent.common.db_utils import normalize_db_url as _normalize_db_url
from agent.common.db_utils import redact_db_url
from agent.knowledge import document_metadata_decode as decode_impl
from agent.knowledge import document_metadata_engines as engines_impl
from agent.knowledge import document_metadata_fields as fields_impl
from agent.knowledge import document_metadata_mail as mail_impl
from agent.knowledge import document_metadata_reads as reads_impl
from agent.knowledge import document_metadata_records as records_impl
from agent.knowledge import document_metadata_revisions as revisions_impl
from agent.knowledge import document_metadata_schema as schema_impl
from agent.knowledge import document_metadata_tags as tags_impl
from agent.knowledge.document_metadata_constants import TABLE_NAME
from agent.knowledge.document_metadata_constants import logger
from agent.knowledge.document_metadata_helpers import LinkOutcome
from agent.knowledge.document_metadata_helpers import _decode_page_count
from agent.knowledge.document_metadata_helpers import dismissed_revision_ids
from agent.knowledge.document_metadata_helpers import dismissed_revisions

__all__ = [
    "DocumentMetadataStore",
    "LinkOutcome",
    "TABLE_NAME",
    "_decode_page_count",
    "_normalize_db_url",
    "dismissed_revision_ids",
    "dismissed_revisions",
]


class DocumentMetadataStore:
    _async_engine_cache: dict[str, tuple[Any, float]] = {}
    _sync_engine_cache: dict[str, tuple[Any, float]] = {}
    _cache_lock = threading.Lock()
    _tables_initialized: set[str] = set()

    _link_lock = threading.Lock()

    def __init__(self, db_url: str):
        self.db_url = db_url
        self._sync_engine = self._get_or_create_sync_engine(db_url)
        self._ensure_table_sync()
        logger.info("DocumentMetadataStore initialized: %s", redact_db_url(db_url))

    _CAPTURE_TYPES: dict[str, type | tuple[type, ...]] = {
        "captured_at": str,
        "latitude": (int, float),
        "longitude": (int, float),
        "camera": str,
    }

    _get_or_create_sync_engine = classmethod(engines_impl._get_or_create_sync_engine)
    _get_or_create_async_engine = classmethod(engines_impl._get_or_create_async_engine)
    _cleanup_stale_engines = classmethod(engines_impl._cleanup_stale_engines)
    _is_postgres = schema_impl._is_postgres
    _ensure_table_sync = schema_impl._ensure_table_sync
    _ensure_table_async = classmethod(schema_impl._ensure_table_async)
    _run_schema = schema_impl._run_schema
    _rename_legacy_doc_classes = schema_impl._rename_legacy_doc_classes
    _create_retained_table = schema_impl._create_retained_table
    _create_table = schema_impl._create_table
    _add_column_if_missing = schema_impl._add_column_if_missing
    _ensure_index = schema_impl._ensure_index
    register = records_impl.register
    adopt_document_id = records_impl.adopt_document_id
    _take_back_retained = records_impl._take_back_retained
    _closes_a_loop = staticmethod(records_impl._closes_a_loop)
    _forget_retained = staticmethod(records_impl._forget_retained)
    set_tags_by_person = tags_impl.set_tags_by_person
    set_topics_by_person = tags_impl.set_topics_by_person
    get_topic_vocabulary = tags_impl.get_topic_vocabulary
    _set_person_list = tags_impl._set_person_list
    set_doc_class = fields_impl.set_doc_class
    get_doc_class = fields_impl.get_doc_class
    get_doc_classes_batch = fields_impl.get_doc_classes_batch
    set_doc_class_suggestion = fields_impl.set_doc_class_suggestion
    get_doc_class_suggestions_batch = fields_impl.get_doc_class_suggestions_batch
    set_display_title = fields_impl.set_display_title
    get_display_title = fields_impl.get_display_title
    get_display_titles_batch = fields_impl.get_display_titles_batch
    set_folder_path = fields_impl.set_folder_path
    get_folder_path = fields_impl.get_folder_path
    get_folder_paths_batch = fields_impl.get_folder_paths_batch
    set_added_at = fields_impl.set_added_at
    set_provenance = fields_impl.set_provenance
    set_capture = fields_impl.set_capture
    set_mail_thread = mail_impl.set_mail_thread
    set_mail_origin = mail_impl.set_mail_origin
    set_revision_facts = fields_impl.set_revision_facts
    set_reading = fields_impl.set_reading
    set_page_count = fields_impl.set_page_count
    set_superseded_by = revisions_impl.set_superseded_by
    set_revision_suggestion = revisions_impl.set_revision_suggestion
    dismiss_revision_suggestion = revisions_impl.dismiss_revision_suggestion
    reopen_revision_suggestion = revisions_impl.reopen_revision_suggestion
    _rewrite_suggestion = revisions_impl._rewrite_suggestion
    link_revision = revisions_impl.link_revision
    _link_revision_locked = revisions_impl._link_revision_locked
    _write_link = revisions_impl._write_link
    set_change_summary = fields_impl.set_change_summary
    documents_linked_to = revisions_impl.documents_linked_to
    get_superseded_files = revisions_impl.get_superseded_files
    get_superseded_ids = revisions_impl.get_superseded_ids
    _update_column = fields_impl._update_column
    _get_column = fields_impl._get_column
    _get_column_batch = fields_impl._get_column_batch
    find_tmp_upload_names = fields_impl.find_tmp_upload_names
    list_collections = fields_impl.list_collections
    _decode_tags = staticmethod(decode_impl._decode_tags)
    _decode_json = staticmethod(decode_impl._decode_json)
    _decode_object = classmethod(decode_impl._decode_object)
    _decode_revision_facts = staticmethod(decode_impl._decode_revision_facts)
    _normalise_suggestion = staticmethod(decode_impl._normalise_suggestion)
    _decode_suggestion = classmethod(decode_impl._decode_suggestion)
    _row_to_document = reads_impl._row_to_document
    _attach_supersedes = staticmethod(reads_impl._attach_supersedes)
    _iso_date = staticmethod(reads_impl._iso_date)
    get_all = reads_impl.get_all
    get_many = reads_impl.get_many
    get_all_async = reads_impl.get_all_async
    unregister = records_impl.unregister
    _retain = records_impl._retain
    _forget_links_to = records_impl._forget_links_to
    clear_collection = records_impl.clear_collection
    dispose_engine = classmethod(engines_impl.dispose_engine)
