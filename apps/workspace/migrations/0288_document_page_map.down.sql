-- Reverse 0288: no page map. ORDER: roll the frontend back first; the newer
-- build reads and writes the table.
--
-- Lossy, and deliberately so: every row is derived from a document at ingest
-- and the next reading rebuilds it. An older build has no reader for it.
DROP TABLE IF EXISTS "document_page_map";
