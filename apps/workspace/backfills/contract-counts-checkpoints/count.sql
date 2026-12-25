-- drop after release 2027-W02: read-only. Drafts that only their old folder still holds.

SELECT store, rows FROM (
  SELECT 1 AS n, 'drafts under the old folder only' AS store, count(*) AS rows
    FROM store o WHERE o.prefix LIKE 'conversation.%.drafts' AND o.key LIKE '/entwuerfe/%'
      AND NOT EXISTS (SELECT 1 FROM store n WHERE n.prefix = o.prefix AND n.key = '/drafts/' || substr(o.key, length('/entwuerfe/') + 1))
) AS counts ORDER BY n;
