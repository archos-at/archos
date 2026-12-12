CREATE TABLE files.forgotten (
    id       uuid PRIMARY KEY,
    org      text NOT NULL,
    file     uuid NOT NULL,
    scope    text NOT NULL,
    name     text NOT NULL,
    folder   text NOT NULL,
    wanted   text NOT NULL,
    round    integer NOT NULL,
    reading  jsonb NOT NULL,
    revision bigint NOT NULL,
    changed  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX forgotten_changed ON files.forgotten (changed);
