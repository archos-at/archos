-- Reverse 0289: the storey back in the short form the older build wrote and
-- shows ('EG', '1. OG'). ORDER: roll the frontend and the ingest back first; the
-- newer build writes the codes the constraint guards.
ALTER TABLE "document_page_map" DROP CONSTRAINT IF EXISTS "document_page_map_storey_known";
--> statement-breakpoint
UPDATE "document_page_map" SET "storey" = CASE
  WHEN "storey" = 'basement' THEN 'KG'
  WHEN "storey" = 'lower_ground' THEN 'UG'
  WHEN "storey" = 'ground' THEN 'EG'
  WHEN "storey" = 'upper' THEN 'OG'
  WHEN "storey" = 'mezzanine' THEN 'ZG'
  WHEN "storey" = 'attic' THEN 'DG'
  WHEN "storey" ~ '^upper_[0-9]+$' THEN split_part("storey", '_', 2) || '. OG'
  WHEN "storey" ~ '^lower_[0-9]+$' THEN split_part("storey", '_', 2) || '. UG'
  ELSE "storey"
END
WHERE "storey" IS NOT NULL;
