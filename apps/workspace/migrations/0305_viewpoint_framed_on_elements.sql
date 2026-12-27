-- A view of a model may name its elements without a camera: whoever opens it
-- frames those elements (ADR-0122, one door for marks on models). A person's
-- viewer captures a camera; an agent, which sees no screen, names the elements
-- it found in the model, and BCF allows a viewpoint without a camera too.
-- A view without a camera must select at least one element, or it shows nothing.
ALTER TABLE "annotation_viewpoints" ALTER COLUMN "camera" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "annotation_viewpoints" DROP CONSTRAINT IF EXISTS annotation_viewpoints_camera_known;
--> statement-breakpoint
ALTER TABLE "annotation_viewpoints"
  ADD CONSTRAINT annotation_viewpoints_camera_known
    CHECK (
      ("camera" IS NULL AND cardinality("selection_ids") > 0)
      OR (jsonb_typeof("camera") = 'object' AND "camera"->>'type' IN ('perspective', 'orthographic'))
    );
