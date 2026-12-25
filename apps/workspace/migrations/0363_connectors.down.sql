-- Reverses 0363. Every connector and every sign-in is lost, and a chat that
-- read from a connector is no longer held to its owner.
ALTER TABLE "conversations" DROP COLUMN IF EXISTS "connectors_used_at";
--> statement-breakpoint
DROP TABLE IF EXISTS "connector_chat_switches";
--> statement-breakpoint
DROP TABLE IF EXISTS "connector_icons";
--> statement-breakpoint
DROP TABLE IF EXISTS "connector_accounts";
--> statement-breakpoint
DROP TABLE IF EXISTS "connectors";
