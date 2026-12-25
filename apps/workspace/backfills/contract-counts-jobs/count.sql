-- drop after release 2027-W02: read-only. Old names the backend still translates at every start.

SELECT store, rows FROM (
  SELECT 1 AS n, 'documents with an old class name' AS store, count(*) AS rows
    FROM document_metadata
    WHERE doc_class IN ('oib_richtlinie', 'oib_leitfaden', 'oib_erlaeuterung', 'oib_begriffe', 'oib_referenz', 'oib_aenderung', 'norm_extern', 'gesetz', 'sonstiges')
       OR doc_class_suggestion IN ('oib_richtlinie', 'oib_leitfaden', 'oib_erlaeuterung', 'oib_begriffe', 'oib_referenz', 'oib_aenderung', 'norm_extern', 'gesetz', 'sonstiges')
  UNION ALL SELECT 2, 'tables under an old name', count(*)
    FROM unnest(ARRAY['summaries', 'document_fassung_retained']) AS old (name) WHERE to_regclass(old.name) IS NOT NULL
  UNION ALL SELECT 3, 'country marks never written', count(*)
    FROM (SELECT 1) AS once
    WHERE NOT EXISTS (SELECT 1 FROM oib_corpus_marks WHERE file_name = '__legacy_country_backfill_done__')
) AS counts ORDER BY n;
