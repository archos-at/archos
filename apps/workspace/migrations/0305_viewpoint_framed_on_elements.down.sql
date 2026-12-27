-- Reverse 0305. ORDER: roll the frontend back first; the newer builds write
-- views without a camera.
--
-- LOSSY: every mark whose only view has no camera is deleted with its thread
-- (a mark anchored to a view means nothing without one), and every other view
-- without a camera is deleted.
DELETE FROM "document_annotations" AS mark
  WHERE mark."anchor" = 'view'
    AND NOT EXISTS (
      SELECT 1 FROM "annotation_viewpoints" AS view
        WHERE view."annotation_id" = mark."id" AND view."camera" IS NOT NULL
    );
--> statement-breakpoint
DELETE FROM "annotation_viewpoints" WHERE "camera" IS NULL;
--> statement-breakpoint
ALTER TABLE "annotation_viewpoints" DROP CONSTRAINT IF EXISTS annotation_viewpoints_camera_known;
--> statement-breakpoint
ALTER TABLE "annotation_viewpoints"
  ADD CONSTRAINT annotation_viewpoints_camera_known
    CHECK (jsonb_typeof("camera") = 'object' AND "camera"->>'type' IN ('perspective', 'orthographic'));
--> statement-breakpoint
ALTER TABLE "annotation_viewpoints" ALTER COLUMN "camera" SET NOT NULL;
