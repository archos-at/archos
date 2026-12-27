-- Reverse 0362. Lossy: which page a page was made in and which documents it
-- names go with the tables. The pages stay as documents; a draft still settling
-- stays an ordinary draft.
DROP TABLE IF EXISTS "page_links";
DROP TABLE IF EXISTS "pages";
