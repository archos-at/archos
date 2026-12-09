CREATE SEQUENCE files.revision AS bigint;

-- A listener may still hold a revision of a document whose tombstone was told and deleted, and no table
-- remembers it; the highest revision on prod before this sequence was 57 (2026-12-09).
SELECT setval('files.revision', greatest(
    1000000,
    (SELECT coalesce(max(revision), 0) FROM files.document),
    (SELECT coalesce(max(revision), 0) FROM files.forgotten)
));

ALTER TABLE files.document ALTER COLUMN revision SET DEFAULT nextval('files.revision');
