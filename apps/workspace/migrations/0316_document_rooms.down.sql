-- Reverse 0316. ORDER: roll the frontend and the agent back first; the newer
-- builds read and write a page's rooms when a drawing is opened.
--
-- LOSSY: every stored room and every correction a person drew is deleted.
-- The rooms are read again from the drawing when a page is opened; the
-- corrections are not, and nothing else keeps them.
DROP TABLE IF EXISTS "document_room_corrections";
DROP TABLE IF EXISTS "document_rooms";
DROP TABLE IF EXISTS "document_room_pages";
