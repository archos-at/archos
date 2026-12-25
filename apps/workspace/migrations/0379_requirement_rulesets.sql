-- 0379: a requirement a model check measures is a record, not a number in code.
--
-- A ruleset of the new purpose `requirement` with the payload schema
-- `requirement.v1` states, for one edition, the limits its text sets on one kind
-- of element, each with the point and the words it is read from. It names that
-- edition (`basis_edition_id`), so a check finds it by the edition that binds at
-- the site.
--
-- Only CHECKs widen; no row is touched. Applying it twice changes nothing.

ALTER TABLE "knowledge_ruleset_revisions" DROP CONSTRAINT IF EXISTS knowledge_ruleset_revisions_purpose_known;
--> statement-breakpoint
ALTER TABLE "knowledge_ruleset_revisions" ADD CONSTRAINT knowledge_ruleset_revisions_purpose_known CHECK (
  "purpose" IN ('classification', 'derivation', 'reference_date', 'competence',
    'fact_definitions', 'fact_sources', 'advice_policy', 'terminology', 'citation_style', 'requirement'));
--> statement-breakpoint
ALTER TABLE "knowledge_ruleset_revisions" DROP CONSTRAINT IF EXISTS knowledge_ruleset_revisions_schema_known;
--> statement-breakpoint
ALTER TABLE "knowledge_ruleset_revisions" ADD CONSTRAINT knowledge_ruleset_revisions_schema_known CHECK (
  "payload_schema" IS NULL OR "payload_schema" IN (
    'decision_table.v1', 'fact_definitions.v1', 'fact_sources.v1', 'advice_policy.v1', 'terminology.v1',
    'citation_style.v1', 'requirement.v1'));
--> statement-breakpoint
ALTER TABLE "knowledge_ruleset_revisions" DROP CONSTRAINT IF EXISTS knowledge_ruleset_revisions_requirement_purpose;
--> statement-breakpoint
ALTER TABLE "knowledge_ruleset_revisions" ADD CONSTRAINT knowledge_ruleset_revisions_requirement_purpose CHECK (
  "payload_schema" IS DISTINCT FROM 'requirement.v1' OR ("purpose" = 'requirement' AND "basis_edition_id" IS NOT NULL));
