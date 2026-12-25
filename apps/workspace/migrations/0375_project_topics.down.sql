-- Reverse 0375. ORDER: roll the frontend back first; the newer builds read the
-- topics of every mail thread they show.
--
-- LOSSY: every topic and every assignment of a mail thread or a mail to a topic
-- is deleted. Nothing else keeps them; the mail itself is untouched.
DROP TABLE IF EXISTS "mail_entry_topics";
--> statement-breakpoint
DROP TABLE IF EXISTS "mail_thread_topics";
--> statement-breakpoint
DROP TABLE IF EXISTS "project_topics";
