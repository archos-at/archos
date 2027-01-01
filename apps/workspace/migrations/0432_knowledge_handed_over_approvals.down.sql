\set ON_ERROR_STOP on
-- Reverse 0432. ORDER: roll the frontend back first; the newer build writes `handed_over` approvals.
--
-- LOSSY: the comparisons and the second reader's readings go, and with them which page each handed-over approval was compared with; the
-- operators who handed approvals over are asked again. Approvals and verdicts written as `handed_over`
-- stay; the restored CHECKs are NOT VALID and hold only new rows.
DROP TRIGGER IF EXISTS knowledge_review_decisions_handed_over ON "knowledge_review_decisions";
--> statement-breakpoint
DROP FUNCTION IF EXISTS knowledge_handed_over_check_is_compared();
--> statement-breakpoint
ALTER TABLE "knowledge_review_decisions" DROP CONSTRAINT IF EXISTS knowledge_review_decisions_source_known;
--> statement-breakpoint
ALTER TABLE "knowledge_review_decisions" ADD CONSTRAINT knowledge_review_decisions_source_known
  CHECK ("decision_source" IN ('app', 'elicitation', 'agent', 'carried')) NOT VALID;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION knowledge_approval_four_eyes() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE authored boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM knowledge_change_requests WHERE id = NEW.change_request_id AND status = 'submitted') THEN
    RAISE EXCEPTION 'only a submitted change request is approved' USING ERRCODE = 'check_violation';
  END IF;
  authored := EXISTS (SELECT 1 FROM knowledge_revisions WHERE change_request_id = NEW.change_request_id AND created_by = NEW.approver);
  IF authored AND NEW.override_reason IS NULL THEN
    RAISE EXCEPTION 'an approver may not approve a change request holding a revision they wrote' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT authored AND NEW.override_reason IS NOT NULL THEN
    RAISE EXCEPTION 'an override approval is for an author of the change request' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS knowledge_approvals_handed_over ON "knowledge_approvals";
--> statement-breakpoint
DROP FUNCTION IF EXISTS knowledge_handed_over_is_compared();
--> statement-breakpoint
ALTER TABLE "knowledge_approvals" DROP CONSTRAINT IF EXISTS knowledge_approvals_handed_over_alone;
--> statement-breakpoint
ALTER TABLE "knowledge_approvals" DROP CONSTRAINT IF EXISTS knowledge_approvals_source_known;
--> statement-breakpoint
ALTER TABLE "knowledge_approvals" ADD CONSTRAINT knowledge_approvals_source_known
  CHECK ("decision_source" IN ('app', 'elicitation', 'carried')) NOT VALID;
--> statement-breakpoint
DROP FUNCTION IF EXISTS knowledge_sources_uncompared(uuid);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION knowledge_sources_unchecked(request uuid) RETURNS boolean
  LANGUAGE sql STABLE AS $$
  WITH released AS (
    SELECT DISTINCT ON (record_id) revision_id, created_by, created_at, provenance FROM knowledge_revisions
    WHERE change_request_id = request ORDER BY record_id, created_at DESC, revision_id DESC
  )
  SELECT EXISTS (
    SELECT 1
    FROM released r
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(r.provenance -> 'citations') = 'array' THEN r.provenance -> 'citations' ELSE '[]'::jsonb END
    ) AS c(citation)
    JOIN knowledge_citation_captures k ON k.id::text = c.citation ->> 'captureId'
    WHERE NOT knowledge_capture_counts_as_fetched(k.basis, k.source_id, k.source_origin, k.source_revision_id, k.created_at)
      AND NOT EXISTS (
        SELECT 1 FROM knowledge_review_decisions d
        WHERE d.revision_id = r.revision_id AND d.source_checked
          AND (d.reviewer <> r.created_by OR knowledge_single_operator())
      )
  ) OR EXISTS (
    SELECT 1
    FROM released r
    JOIN knowledge_manifestation_revisions m ON m.revision_id = r.revision_id
    WHERE m.corpus_file IS NOT NULL
      AND NOT knowledge_text_counts_as_fetched(r.provenance, m.corpus_file, m.sha256, r.created_at)
      AND NOT EXISTS (
        SELECT 1 FROM knowledge_review_decisions d
        WHERE d.revision_id = r.revision_id AND d.source_checked
          AND (knowledge_single_operator()
               OR (d.reviewer <> r.created_by AND d.reviewer IS DISTINCT FROM (r.provenance #>> '{text,attachedBy}')))
      )
  )
$$;
--> statement-breakpoint
DROP FUNCTION IF EXISTS knowledge_revision_uncompared(uuid);
--> statement-breakpoint
DROP FUNCTION IF EXISTS knowledge_comparing_source_stands(text, uuid);
--> statement-breakpoint
DROP FUNCTION IF EXISTS knowledge_records_not_read(uuid);
--> statement-breakpoint
DROP TABLE IF EXISTS "knowledge_source_readings";
--> statement-breakpoint
DROP FUNCTION IF EXISTS knowledge_reading_in_request();
--> statement-breakpoint
DROP TABLE IF EXISTS "knowledge_source_comparisons";
--> statement-breakpoint
DROP FUNCTION IF EXISTS knowledge_comparison_in_request();
--> statement-breakpoint
DELETE FROM "platform_handovers" WHERE "act" = 'knowledge_approve';
--> statement-breakpoint
ALTER TABLE "platform_handovers" DROP CONSTRAINT IF EXISTS platform_handovers_act_known;
--> statement-breakpoint
ALTER TABLE "platform_handovers" ADD CONSTRAINT platform_handovers_act_known
  CHECK ("act" IN ('fleet_settings', 'knowledge_publish'));
