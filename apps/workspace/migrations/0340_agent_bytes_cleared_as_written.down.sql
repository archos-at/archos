-- Reverse 0340: nothing to undo. The build of before does not read
-- `screened_hash` on an agent document, and screening writes the same value
-- when it passes the bytes.
SELECT 1;
