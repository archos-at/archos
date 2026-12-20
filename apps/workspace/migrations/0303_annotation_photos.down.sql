-- Reverse 0303. ORDER: roll the frontend back first; the newer builds read and
-- write photos on annotations and replies.
--
-- LOSSY: every photo row is deleted. The bytes stay in the document buckets,
-- unreferenced, until their document is erased.
DROP TABLE IF EXISTS "annotation_photos";
