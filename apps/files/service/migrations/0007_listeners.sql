ALTER TABLE files.document ADD COLUMN told_agent bigint NOT NULL DEFAULT 0;
UPDATE files.document SET told_agent = told;
CREATE INDEX document_untold_agent ON files.document (changed) WHERE told_agent < revision;

ALTER TABLE files.forgotten ADD COLUMN told bigint NOT NULL DEFAULT 0, ADD COLUMN told_agent bigint NOT NULL DEFAULT 0;

CREATE TABLE files.refused (
    listener   text NOT NULL,
    id         uuid NOT NULL,
    refusals   integer NOT NULL,
    tell_after timestamptz NOT NULL,
    PRIMARY KEY (listener, id)
);
