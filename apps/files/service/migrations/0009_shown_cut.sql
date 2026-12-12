ALTER TABLE files.document
    ADD COLUMN shown_cut integer,
    ADD COLUMN recut_skipped integer,
    ADD COLUMN recut_skipped_why text,
    ADD COLUMN recut_attempts smallint NOT NULL DEFAULT 0;

UPDATE files.document
SET shown_cut = coalesce(substring(shown_label FROM '\x1f[^\x1f]*\x1f([0-9]+)$')::integer, 1),
    shown_label = regexp_replace(shown_label, '(\x1f[^\x1f]*)\x1f[0-9]+$', '\1')
WHERE shown_label IS NOT NULL;
