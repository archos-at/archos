-- Reverse 0374. The annotations hold everything their issues held, so nothing a person wrote is lost: every issue at
-- home on a document goes, and with it which annotations of one carry were one matter.
DROP VIEW IF EXISTS annotation_item_replies;
--> statement-breakpoint
DROP VIEW IF EXISTS annotation_items;
--> statement-breakpoint
DROP TRIGGER IF EXISTS issue_reply_follows_annotation_reply ON "document_annotation_replies";
--> statement-breakpoint
DROP TRIGGER IF EXISTS document_takes_its_annotations ON "documents";
--> statement-breakpoint
DROP TRIGGER IF EXISTS annotation_tells_its_issue ON "document_annotations";
--> statement-breakpoint
DROP TRIGGER IF EXISTS annotation_finds_its_issue ON "document_annotations";
--> statement-breakpoint
DROP FUNCTION IF EXISTS issue_reply_follows_annotation_reply(), document_takes_its_annotations(), annotation_tells_its_issue(),
  annotation_finds_its_issue(), issue_loses_its_place(uuid, text), issue_follows_annotation(uuid, document_annotations);
--> statement-breakpoint
SELECT secure_table('project_issue_replies', 'organization_id = current_org()');
--> statement-breakpoint
SELECT secure_table('project_issues', 'organization_id = current_org()');
--> statement-breakpoint
DELETE FROM "project_issue_replies" WHERE "annotation_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX IF EXISTS "idx_project_issue_replies_annotation";
--> statement-breakpoint
ALTER TABLE "project_issue_replies"
  DROP CONSTRAINT IF EXISTS "project_issue_replies_somewhere",
  DROP COLUMN IF EXISTS "annotation_id",
  DROP COLUMN IF EXISTS "mentions",
  DROP COLUMN IF EXISTS "addresses_agent",
  DROP COLUMN IF EXISTS "edited_at",
  DROP COLUMN IF EXISTS "source_comment_guid",
  DROP COLUMN IF EXISTS "import_id",
  DROP COLUMN IF EXISTS "imported_by",
  DROP COLUMN IF EXISTS "source_author",
  DROP COLUMN IF EXISTS "source_date",
  ALTER COLUMN "issue_id" SET NOT NULL;
--> statement-breakpoint
DROP INDEX IF EXISTS "uniq_document_annotations_issue_place";
--> statement-breakpoint
DROP INDEX IF EXISTS "idx_document_annotations_issue";
--> statement-breakpoint
ALTER TABLE "document_annotations"
  DROP CONSTRAINT IF EXISTS "document_annotations_nobody_settles",
  DROP COLUMN IF EXISTS "issue_id",
  DROP COLUMN IF EXISTS "carried_on";
--> statement-breakpoint
DELETE FROM "project_issues" WHERE "home_document_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX IF EXISTS "idx_project_issues_home_document";
--> statement-breakpoint
ALTER TABLE "project_issues"
  DROP CONSTRAINT IF EXISTS "project_issues_one_home",
  DROP CONSTRAINT IF EXISTS "project_issues_numbered_in_its_project",
  DROP CONSTRAINT IF EXISTS "project_issues_status_known",
  DROP CONSTRAINT IF EXISTS "project_issues_closing_complete",
  DROP CONSTRAINT IF EXISTS "project_issues_kind_known",
  DROP CONSTRAINT IF EXISTS "project_issues_kind_on_a_document",
  DROP CONSTRAINT IF EXISTS "project_issues_author_known",
  DROP CONSTRAINT IF EXISTS "project_issues_only_agent_proposes",
  DROP CONSTRAINT IF EXISTS "project_issues_agent_needs_a_person",
  DROP CONSTRAINT IF EXISTS "project_issues_acceptance_complete",
  DROP CONSTRAINT IF EXISTS "project_issues_delegation_complete",
  DROP CONSTRAINT IF EXISTS "project_issues_delegated_while_open",
  DROP CONSTRAINT IF EXISTS "project_issues_done_complete",
  DROP CONSTRAINT IF EXISTS "project_issues_done_while_open",
  DROP CONSTRAINT IF EXISTS "project_issues_sent_after_done",
  DROP CONSTRAINT IF EXISTS "project_issues_finding_grouped",
  DROP CONSTRAINT IF EXISTS "project_issues_finding_known",
  DROP CONSTRAINT IF EXISTS "project_issues_subject_on_a_finding",
  DROP CONSTRAINT IF EXISTS "project_issues_set_aside_reason_known",
  DROP CONSTRAINT IF EXISTS "project_issues_set_aside_note_with_reason",
  DROP CONSTRAINT IF EXISTS "project_issues_done_how_known",
  DROP CONSTRAINT IF EXISTS "project_issues_done_in_bounded",
  DROP CONSTRAINT IF EXISTS "project_issues_title_length",
  DROP CONSTRAINT IF EXISTS "project_issues_basis_length",
  DROP CONSTRAINT IF EXISTS "project_issues_mentions_bounded",
  DROP CONSTRAINT IF EXISTS "project_issues_source_author_length",
  DROP CONSTRAINT IF EXISTS "project_issues_source_words_list",
  DROP CONSTRAINT IF EXISTS "project_issues_set_aside_closes_a_finding";
--> statement-breakpoint
ALTER TABLE "project_issues"
  DROP COLUMN IF EXISTS "home_document_id",
  DROP COLUMN IF EXISTS "kind",
  DROP COLUMN IF EXISTS "title",
  DROP COLUMN IF EXISTS "mentions",
  DROP COLUMN IF EXISTS "basis",
  DROP COLUMN IF EXISTS "finding",
  DROP COLUMN IF EXISTS "finding_group_id",
  DROP COLUMN IF EXISTS "finding_subject",
  DROP COLUMN IF EXISTS "set_aside_reason",
  DROP COLUMN IF EXISTS "set_aside_note",
  DROP COLUMN IF EXISTS "author_kind",
  DROP COLUMN IF EXISTS "accepted_by",
  DROP COLUMN IF EXISTS "accepted_at",
  DROP COLUMN IF EXISTS "delegated_by",
  DROP COLUMN IF EXISTS "delegated_at",
  DROP COLUMN IF EXISTS "done_by",
  DROP COLUMN IF EXISTS "done_at",
  DROP COLUMN IF EXISTS "done_how",
  DROP COLUMN IF EXISTS "done_in",
  DROP COLUMN IF EXISTS "sent_at",
  DROP COLUMN IF EXISTS "source_author",
  DROP COLUMN IF EXISTS "source_date",
  DROP COLUMN IF EXISTS "source_words",
  ALTER COLUMN "project_id" SET NOT NULL,
  ALTER COLUMN "number" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "project_issues"
  ADD CONSTRAINT "project_issues_status_known" CHECK ("status" IN ('open', 'resolved', 'dismissed')),
  ADD CONSTRAINT "project_issues_closing_complete"
    CHECK (("status" = 'open') = ("closed_by" IS NULL) AND ("closed_by" IS NULL) = ("closed_at" IS NULL));
