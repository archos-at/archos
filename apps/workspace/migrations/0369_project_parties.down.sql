-- Reverse 0369. ORDER: roll the frontend back first; the newer builds read the
-- parties for every mail and mail thread they show.
--
-- LOSSY: every party, every address rule („Wer ist das?“ answers) and every
-- role an office added is deleted. Nothing else keeps them; the mail itself
-- is untouched.
DROP TABLE IF EXISTS "project_party_addresses";
--> statement-breakpoint
DROP TABLE IF EXISTS "project_parties";
--> statement-breakpoint
DROP TABLE IF EXISTS "party_roles";
