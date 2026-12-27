-- drop after release 2027-W02: files database. A text the agent kept was filed under
-- its chat's id without the s_ prefix, a name no chat deletion asks for. Idempotent.

UPDATE files.file
   SET home = left('chat.s_' || substr(home, 6), 200)
 WHERE media = 'text/plain' AND home LIKE 'chat.%' AND home NOT LIKE 'chat.s\_%';
