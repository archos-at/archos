-- 0432: a platform operator hands source checks and approvals of country law to their own agent (ADR-0239).
--
-- `platform_handovers` knows the act `knowledge_approve`. `handed_over` becomes a decision source of an
-- approval and of a source check, and the database holds what the platform must have seen first:
--
-- - `knowledge_source_comparisons`: the platform found a record's quote on the cited official page, or the
--   bytes of its text at an official address. One row per revision and capture; `capture_id` NULL is the
--   record's own text. Append-only.
-- - `knowledge_source_readings`: a second reader, a model that sees the entry and its source text and nothing
--   of who wrote it, found that every claim follows, or doubted. Append-only, and one doubt outweighs every
--   other reading of its revision, so it stays until a person decides.
-- - A comparison counts while its source stands: built in (`source_revision_id` NULL), or released by a
--   request whose second review is neither due nor disputed, and not rolled back. A withdrawn source takes
--   its comparisons back, and with them the source checks that rest on them.
-- - An approval `handed_over` needs a reason (so the request is `single`, never `four_eyes`, and owes its
--   second review where one is owed), stands in for the domain expert alone, and is refused while a record
--   of the request has a citation or a text without its comparison, was not read a second time or was doubted, or registers a source: what counts as
--   an official source stays a person's word.
-- - A verdict is `handed_over` only as a source check, on a revision with a comparison.
--
-- Second reviews keep their CHECK: a person gives them.
--
-- Locks: two new, empty tables; CHECKs swapped on platform tables of a few thousand rows.
ALTER TABLE "platform_handovers" DROP CONSTRAINT IF EXISTS platform_handovers_act_known;
--> statement-breakpoint
ALTER TABLE "platform_handovers" ADD CONSTRAINT platform_handovers_act_known
  CHECK ("act" IN ('fleet_settings', 'knowledge_publish', 'knowledge_approve'));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "knowledge_source_comparisons" (
  "id" uuid PRIMARY KEY NOT NULL,
  "change_request_id" uuid NOT NULL REFERENCES "knowledge_change_requests" ("id"),
  "revision_id" uuid NOT NULL REFERENCES "knowledge_revisions" ("revision_id"),
  "capture_id" uuid REFERENCES "knowledge_citation_captures" ("id"),
  "source_id" text NOT NULL,
  "source_revision_id" uuid,
  "url" text NOT NULL,
  "sha256" text NOT NULL,
  "passages" jsonb NOT NULL,
  "compared_at" timestamp with time zone NOT NULL,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT knowledge_source_comparisons_sha256_hex CHECK ("sha256" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "knowledge_source_comparisons_once_idx"
  ON "knowledge_source_comparisons" ("revision_id", "capture_id") NULLS NOT DISTINCT;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "knowledge_source_comparisons_request_idx" ON "knowledge_source_comparisons" ("change_request_id");
--> statement-breakpoint
DROP TRIGGER IF EXISTS knowledge_source_comparisons_append_only ON "knowledge_source_comparisons";
--> statement-breakpoint
CREATE TRIGGER knowledge_source_comparisons_append_only BEFORE UPDATE OR DELETE ON "knowledge_source_comparisons"
  FOR EACH ROW EXECUTE FUNCTION knowledge_append_only();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION knowledge_comparison_in_request() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM knowledge_revisions
                 WHERE revision_id = NEW.revision_id AND change_request_id = NEW.change_request_id)
     OR (NEW.capture_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM knowledge_citation_captures WHERE id = NEW.capture_id AND change_request_id = NEW.change_request_id)) THEN
    RAISE EXCEPTION 'a comparison names a revision and a capture of its own change request' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS knowledge_source_comparisons_in_request ON "knowledge_source_comparisons";
--> statement-breakpoint
CREATE TRIGGER knowledge_source_comparisons_in_request BEFORE INSERT ON "knowledge_source_comparisons"
  FOR EACH ROW EXECUTE FUNCTION knowledge_comparison_in_request();
--> statement-breakpoint
SELECT secure_table('knowledge_source_comparisons', 'false');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "knowledge_source_readings" (
  "revision_id" uuid NOT NULL REFERENCES "knowledge_revisions" ("revision_id"),
  "change_request_id" uuid NOT NULL REFERENCES "knowledge_change_requests" ("id"),
  "content_sha256" text NOT NULL,
  "verdict" text NOT NULL,
  "doubts" jsonb NOT NULL,
  "model" text NOT NULL,
  "trace_id" text,
  "created_by" text NOT NULL,
  "read_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("revision_id", "content_sha256", "verdict"),
  CONSTRAINT knowledge_source_readings_sha256_hex CHECK ("content_sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT knowledge_source_readings_verdict_known CHECK (
    ("verdict" = 'follows' AND "doubts" = '[]'::jsonb) OR ("verdict" = 'doubt' AND jsonb_array_length("doubts") > 0))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "knowledge_source_readings_request_idx" ON "knowledge_source_readings" ("change_request_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "knowledge_source_readings_doubted_idx" ON "knowledge_source_readings" ("content_sha256") WHERE "verdict" = 'doubt';
--> statement-breakpoint
DROP TRIGGER IF EXISTS knowledge_source_readings_append_only ON "knowledge_source_readings";
--> statement-breakpoint
CREATE TRIGGER knowledge_source_readings_append_only BEFORE UPDATE OR DELETE ON "knowledge_source_readings"
  FOR EACH ROW EXECUTE FUNCTION knowledge_append_only();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION knowledge_reading_in_request() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM knowledge_revisions
                 WHERE revision_id = NEW.revision_id AND change_request_id = NEW.change_request_id) THEN
    RAISE EXCEPTION 'a reading names a revision of its own change request' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS knowledge_source_readings_in_request ON "knowledge_source_readings";
--> statement-breakpoint
CREATE TRIGGER knowledge_source_readings_in_request BEFORE INSERT ON "knowledge_source_readings"
  FOR EACH ROW EXECUTE FUNCTION knowledge_reading_in_request();
--> statement-breakpoint
SELECT secure_table('knowledge_source_readings', 'false');
--> statement-breakpoint
CREATE OR REPLACE FUNCTION knowledge_records_not_read(request uuid) RETURNS boolean
  LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM (
      SELECT DISTINCT ON (record_id) revision_id FROM knowledge_revisions
      WHERE change_request_id = request ORDER BY record_id, created_at DESC, revision_id DESC
    ) p
    WHERE NOT EXISTS (
      SELECT 1 FROM knowledge_source_readings r WHERE r.revision_id = p.revision_id AND r.verdict = 'follows')
      OR EXISTS (
        SELECT 1 FROM knowledge_source_readings r WHERE r.revision_id = p.revision_id AND r.verdict = 'doubt')
  )
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION knowledge_comparing_source_stands(source text, revision uuid) RETURNS boolean
  LANGUAGE sql STABLE AS $$
  SELECT revision IS NULL OR EXISTS (
    SELECT 1
    FROM knowledge_release_moves mv
    JOIN knowledge_change_requests cr ON cr.id = mv.change_request_id
    WHERE mv.record_id = 'source:' || source AND mv.to_revision_id = revision AND mv.channel = 'stable' AND mv.action = 'publish'
      AND (cr.second_review IS NULL OR cr.second_review NOT IN ('due', 'disputed'))
      AND NOT EXISTS (
        SELECT 1 FROM knowledge_release_moves rb
        WHERE rb.record_id = mv.record_id AND rb.channel = 'stable' AND rb.action = 'rollback'
          AND rb.from_revision_id = mv.to_revision_id AND rb.seq > mv.seq
      )
  )
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION knowledge_revision_uncompared(revision uuid) RETURNS boolean
  LANGUAGE sql STABLE AS $$
  WITH proposed AS (
    SELECT revision_id,
      CASE WHEN jsonb_typeof(provenance -> 'citations') = 'array' THEN provenance -> 'citations' ELSE '[]'::jsonb END AS citations
    FROM knowledge_revisions WHERE revision_id = revision
  ), standing AS (
    SELECT capture_id, sha256 FROM knowledge_source_comparisons
    WHERE revision_id = revision AND knowledge_comparing_source_stands(source_id, source_revision_id)
  )
  SELECT NOT EXISTS (SELECT 1 FROM proposed) OR EXISTS (
    SELECT 1 FROM proposed p
    WHERE jsonb_array_length(p.citations) = 0
      OR EXISTS (
        SELECT 1 FROM jsonb_array_elements(p.citations) AS c(citation)
        WHERE NOT EXISTS (SELECT 1 FROM standing k WHERE k.capture_id::text = lower(c.citation ->> 'captureId'))
      )
      OR EXISTS (
        SELECT 1 FROM knowledge_manifestation_revisions m
        WHERE m.revision_id = p.revision_id AND m.corpus_file IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM standing k WHERE k.capture_id IS NULL AND k.sha256 = m.sha256)
      )
  )
$$;
--> statement-breakpoint
-- A record of the request that nobody but a person may approve: it registers a source, cites nothing, or
-- has a citation or a text the platform has not compared with an official source that still stands.
CREATE OR REPLACE FUNCTION knowledge_sources_uncompared(request uuid) RETURNS boolean
  LANGUAGE sql STABLE AS $$
  WITH proposed AS (
    SELECT DISTINCT ON (record_id) revision_id, record_type FROM knowledge_revisions
    WHERE change_request_id = request ORDER BY record_id, created_at DESC, revision_id DESC
  )
  SELECT NOT EXISTS (SELECT 1 FROM proposed)
    OR EXISTS (SELECT 1 FROM proposed p WHERE p.record_type = 'source' OR knowledge_revision_uncompared(p.revision_id))
$$;
--> statement-breakpoint
-- 0233's test; a source check on a handed-over confirmation counts while its comparisons do.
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
          AND (d.decision_source <> 'handed_over' OR NOT knowledge_revision_uncompared(d.revision_id))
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
          AND (d.decision_source <> 'handed_over' OR NOT knowledge_revision_uncompared(d.revision_id))
          AND (knowledge_single_operator()
               OR (d.reviewer <> r.created_by AND d.reviewer IS DISTINCT FROM (r.provenance #>> '{text,attachedBy}')))
      )
  )
$$;
--> statement-breakpoint
ALTER TABLE "knowledge_approvals" DROP CONSTRAINT IF EXISTS knowledge_approvals_source_known;
--> statement-breakpoint
ALTER TABLE "knowledge_approvals" ADD CONSTRAINT knowledge_approvals_source_known
  CHECK ("decision_source" IN ('app', 'elicitation', 'carried', 'handed_over'));
--> statement-breakpoint
ALTER TABLE "knowledge_approvals" DROP CONSTRAINT IF EXISTS knowledge_approvals_handed_over_alone;
--> statement-breakpoint
ALTER TABLE "knowledge_approvals" ADD CONSTRAINT knowledge_approvals_handed_over_alone
  CHECK ("decision_source" <> 'handed_over' OR ("override_reason" IS NOT NULL AND "role" = 'domain_expert'));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION knowledge_handed_over_is_compared() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF knowledge_sources_uncompared(NEW.change_request_id) THEN
    RAISE EXCEPTION 'a handed-over approval needs every record compared with its official source' USING ERRCODE = 'check_violation';
  END IF;
  IF knowledge_records_not_read(NEW.change_request_id) THEN
    RAISE EXCEPTION 'a handed-over approval needs every record read against its source without a doubt' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS knowledge_approvals_handed_over ON "knowledge_approvals";
--> statement-breakpoint
CREATE TRIGGER knowledge_approvals_handed_over BEFORE INSERT ON "knowledge_approvals"
  FOR EACH ROW WHEN (NEW.decision_source = 'handed_over') EXECUTE FUNCTION knowledge_handed_over_is_compared();
--> statement-breakpoint
-- 0214's test, with one more case: an agent's approval is always one given alone, whoever wrote the records.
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
  IF NOT authored AND NEW.override_reason IS NOT NULL AND NEW.decision_source <> 'handed_over' THEN
    RAISE EXCEPTION 'an override approval is for an author of the change request' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
ALTER TABLE "knowledge_review_decisions" DROP CONSTRAINT IF EXISTS knowledge_review_decisions_source_known;
--> statement-breakpoint
ALTER TABLE "knowledge_review_decisions" ADD CONSTRAINT knowledge_review_decisions_source_known
  CHECK ("decision_source" IN ('app', 'elicitation', 'agent', 'carried', 'handed_over'));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION knowledge_handed_over_check_is_compared() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT NEW.source_checked OR knowledge_revision_uncompared(NEW.revision_id) THEN
    RAISE EXCEPTION 'a handed-over verdict is a source check with its comparison' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS knowledge_review_decisions_handed_over ON "knowledge_review_decisions";
--> statement-breakpoint
CREATE TRIGGER knowledge_review_decisions_handed_over BEFORE INSERT ON "knowledge_review_decisions"
  FOR EACH ROW WHEN (NEW.decision_source = 'handed_over') EXECUTE FUNCTION knowledge_handed_over_check_is_compared();
