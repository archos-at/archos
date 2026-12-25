-- drop after release 2027-W02: read-only, files database. The kept texts apply.sql
-- moves to their chat's name: 0 once it has run.

SELECT 'files.file.home of a kept text under the old chat name' AS store, count(*) AS rows
  FROM files.file WHERE media = 'text/plain' AND home LIKE 'chat.%' AND home NOT LIKE 'chat.s\_%';
