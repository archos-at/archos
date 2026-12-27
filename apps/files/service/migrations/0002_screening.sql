ALTER TABLE files.document
    ADD COLUMN held          jsonb,
    ADD COLUMN screened      text CHECK (screened IN ('clean', 'partial', 'unchecked', 'released')),
    ADD COLUMN screened_with jsonb;

DROP INDEX files.document_work;
CREATE INDEX document_work ON files.document (due) WHERE failed IS NULL AND held IS NULL AND done < asked;
