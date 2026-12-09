CREATE SEQUENCE files.revision AS bigint;

-- A listener may still hold a revision of a document whose tombstone was told and deleted, and no table
-- remembers it; the highest revision on prod before this sequence was 57 (2026-12-09).
SELECT setval('files.revision', greatest(
    1000000,
    (SELECT coalesce(max(revision), 0) FROM files.document),
    (SELECT coalesce(max(revision), 0) FROM files.forgotten)
));

ALTER TABLE files.document ALTER COLUMN revision SET DEFAULT nextval('files.revision');

-- During a rollout the replicas it replaces still write revision + 1, so a revision moves past both.
CREATE FUNCTION files.next_revision(revision bigint) RETURNS bigint LANGUAGE sql VOLATILE
    AS $$ SELECT greatest(revision + 1, nextval('files.revision')) $$;
