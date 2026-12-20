-- Reverse 0284. ORDER: roll the frontend back first; the newer build sorts a
-- level by name with this collation.
DROP COLLATION IF EXISTS "natural_name";
