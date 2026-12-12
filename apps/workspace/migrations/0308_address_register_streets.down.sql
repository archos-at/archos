-- Down of address_register_streets: the street table and the entries' prefix index go. Search finds
-- nothing then; the exact lookup of 0210 is untouched.

DROP INDEX IF EXISTS address_register_entries_street_prefix;
--> statement-breakpoint
DROP TABLE IF EXISTS address_register_streets;
