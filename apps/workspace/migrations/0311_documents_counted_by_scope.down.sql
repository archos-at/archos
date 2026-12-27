-- Reverse 0311. ORDER: roll the frontend back first; the newer build counts
-- the documents of every shelf through this function and its storage page
-- fails without it.
DROP FUNCTION IF EXISTS organization_documents_by_scope();
