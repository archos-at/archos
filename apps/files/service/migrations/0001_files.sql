CREATE SCHEMA IF NOT EXISTS files;

CREATE TABLE files.file (
    id      uuid PRIMARY KEY,
    org     text NOT NULL,
    home    text NOT NULL,
    media   text NOT NULL,
    size    bigint NOT NULL,
    sha256  bytea NOT NULL,
    key     text NOT NULL,
    pages   integer,
    gone    boolean NOT NULL DEFAULT false,
    created timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX file_home ON files.file (org, home) INCLUDE (size) WHERE NOT gone;
CREATE INDEX file_gone ON files.file (id) WHERE gone;

CREATE TABLE files.page (
    file   uuid NOT NULL REFERENCES files.file (id) ON DELETE CASCADE,
    number integer NOT NULL,
    width  real NOT NULL,
    height real NOT NULL,
    text   text NOT NULL,
    read   jsonb,
    PRIMARY KEY (file, number)
);

CREATE TABLE files.document (
    id          uuid PRIMARY KEY,
    org         text NOT NULL,
    file        uuid NOT NULL REFERENCES files.file (id),
    scope       text NOT NULL,
    name        text NOT NULL,
    folder      text NOT NULL DEFAULT '',
    wanted      text NOT NULL CHECK (wanted IN ('searchable', 'kept')),
    round       integer NOT NULL DEFAULT 0,
    reading     jsonb NOT NULL DEFAULT '{}',
    bulk        boolean NOT NULL DEFAULT false,
    gone        boolean NOT NULL DEFAULT false,
    asked       bigint NOT NULL DEFAULT 1,
    done        bigint NOT NULL DEFAULT 0,
    shown       text,
    shown_file  uuid,
    shown_round integer,
    pages       integer,
    passages    integer,
    learned     jsonb,
    claim       bigint NOT NULL DEFAULT 0,
    attempts    smallint NOT NULL DEFAULT 0,
    delays      smallint NOT NULL DEFAULT 0,
    due         timestamptz NOT NULL DEFAULT now(),
    lease_until timestamptz,
    waiting     text,
    failed      text,
    revision    bigint NOT NULL DEFAULT 1,
    told        bigint NOT NULL DEFAULT 0,
    created     timestamptz NOT NULL DEFAULT now(),
    changed     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX document_work ON files.document (due) WHERE failed IS NULL AND done < asked;
CREATE INDEX document_leased ON files.document (org) WHERE lease_until IS NOT NULL;
CREATE INDEX document_file ON files.document (file);
CREATE INDEX document_untold ON files.document (changed) WHERE told < revision;
