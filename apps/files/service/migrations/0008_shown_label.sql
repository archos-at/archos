ALTER TABLE files.document ADD COLUMN shown_label text;

UPDATE files.document SET shown_label = name || chr(31) || coalesce(reading -> 'facts' ->> 'doc_class', '') WHERE shown_file IS NOT NULL;
