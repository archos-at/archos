-- drop after release 2027-W02: read-only. Texts stored under a chat name the agent host no longer uses.

SELECT store, rows FROM (
  SELECT 1 AS n, 'texts under an old chat name' AS store, count(*) AS rows
    FROM files.file WHERE home LIKE 'chat.%' AND home NOT LIKE 'chat.s\_%'
) AS counts ORDER BY n;
