-- drop after release 2027-W02: read-only. Columns and rows no server reads once this release runs everywhere.

SELECT store, rows FROM (
  SELECT 1 AS n, 'change rows still tied to an annotation' AS store, count(*) AS rows
    FROM revision_changes WHERE annotation_id IS NOT NULL OR declared_row IS NOT NULL
  UNION ALL SELECT 2, 'permit records with a folder restriction', count(*)
    FROM permit_records WHERE cardinality(restricted_folder_ids) > 0
  UNION ALL SELECT 3, 'permit requirements with a folder restriction', count(*)
    FROM permit_requirements WHERE cardinality(restricted_folder_ids) > 0
  UNION ALL SELECT 4, 'lessons with old votes', count(*)
    FROM platform_lessons WHERE helpful_votes > 0 OR harmful_votes > 0
  UNION ALL SELECT 5, 'mail threads that continue another', count(*)
    FROM mail_threads WHERE continues_thread_id IS NOT NULL
  UNION ALL SELECT 6, 'source credentials already replaced', count(*)
    FROM knowledge_source_credentials WHERE replaced_at IS NOT NULL
  UNION ALL SELECT 7, 'claims of the retired job lanes', count(*)
    FROM bff_job_lane_turns
  UNION ALL SELECT 8, 'document roles with an answer other than the default', count(*)
    FROM document_roles WHERE confidence <> 'declared' OR source <> 'user'
  UNION ALL SELECT 9, 'edition notices that name projects', count(*)
    FROM inbox_items WHERE type = 'base_knowledge.new_edition' AND payload ? 'excerpt'
  UNION ALL SELECT 10, 'revoked model keys still stored', count(*)
    FROM org_llm_credentials WHERE status = 'revoked' AND encrypted_key IS NOT NULL
  UNION ALL SELECT 11, 'retrieval settings nothing reads', count(*)
    FROM platform_retrieval_settings
    WHERE key IN ('web.advanced_max_results', 'ris.max_results', 'ris.page_size', 'ris_catalog.max_matches')
  UNION ALL SELECT 12, 'chat answers whose conversation is gone', count(*)
    FROM answer_contexts a WHERE a.kind IN ('chat', 'run')
      AND NOT EXISTS (SELECT 1 FROM conversations c WHERE c.id::text = a.conversation_id)
  UNION ALL SELECT 13, 'folder reads whose conversation is gone', count(*)
    FROM conversation_restricted_folders r
    WHERE NOT EXISTS (SELECT 1 FROM conversations c WHERE c.id::text = r.conversation_id)
  UNION ALL SELECT 14, 'project reads whose conversation is gone', count(*)
    FROM conversation_source_projects r
    WHERE NOT EXISTS (SELECT 1 FROM conversations c WHERE c.id::text = r.conversation_id)
  UNION ALL SELECT 15, 'platform skills that name a retired act', count(*)
    FROM platform_skills WHERE body ~ 'run-(add-document|write-now)'
  UNION ALL SELECT 16, 'documents filed from a mail', count(*)
    FROM documents WHERE metadata->'filingChoice' ?| ARRAY['mailOrigin', 'mailThread']
  UNION ALL SELECT 17, 'open legal holds', count(*)
    FROM legal_holds WHERE released_at IS NULL
) AS counts ORDER BY n;
