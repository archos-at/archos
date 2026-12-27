-- drop after release 2027-W12: 0374. Read-only, app database. What apply.sql has left to do, and every difference
-- between an annotation and what its issue says of it: 0 on every row once it has run.

SELECT store, rows FROM (
  SELECT 1 AS n, 'document_annotations without an issue' AS store, count(*) AS rows
    FROM document_annotations
   WHERE issue_id IS NULL AND kind <> 'change' AND shape NOT IN ('line', 'path', 'polygon')
  UNION ALL SELECT 2, 'document_annotation_replies not on an issue', count(*)
    FROM document_annotation_replies o WHERE NOT EXISTS (SELECT 1 FROM project_issue_replies r WHERE r.id = o.id)
  UNION ALL SELECT 3, 'document_annotations that read differently from their issue', count(*)
    FROM document_annotations a JOIN annotation_items i ON i.id = a.id WHERE to_jsonb(a) IS DISTINCT FROM to_jsonb(i)
  UNION ALL SELECT 4, 'document_annotation_replies that read differently on their issue', count(*)
    FROM document_annotation_replies o LEFT JOIN annotation_item_replies r ON r.id = o.id
   WHERE to_jsonb(o) - 'author_kind' IS DISTINCT FROM to_jsonb(r) - 'author_kind'
      OR (o.author_kind = 'person') IS DISTINCT FROM (r.author_kind = 'person')
  UNION ALL SELECT 5, 'project_issue_replies on another issue than their annotation, or on none that is left', count(*)
    FROM project_issue_replies r LEFT JOIN document_annotations a ON a.id = r.annotation_id
   WHERE r.annotation_id IS NOT NULL
     AND (r.issue_id IS DISTINCT FROM a.issue_id
          OR NOT EXISTS (SELECT 1 FROM document_annotation_replies o WHERE o.id = r.id))
  UNION ALL SELECT 6, 'project_issues at home on a document they are not at', count(*)
    FROM project_issues i
   WHERE i.home_document_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM document_annotations a
                      WHERE a.issue_id = i.id AND NOT a.carried_on AND a.document_id = i.home_document_id
                        AND a.organization_id = i.organization_id)
) AS counts ORDER BY n;
