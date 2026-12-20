-- Each element's box in IFC world metres, [min x, min y, min z, max x, max y, max z],
-- from the geometry kernel the viewer draws with. The server frames a view that
-- names elements without a camera on these boxes, so every stored view has one
-- (BCF 3.0 requires it). NULL: the element has no shape, or its model was read
-- before this column; `bounds_read` tells the two apart.
ALTER TABLE "bim_elements" ADD COLUMN IF NOT EXISTS "bounds" jsonb;
--> statement-breakpoint
-- Whether the boxes of THIS model have been read. A model read before this
-- migration (or by a pod still on the previous image) stays false, and its boxes
-- are read from its stored source the first time a view on it is framed.
ALTER TABLE "bim_models" ADD COLUMN IF NOT EXISTS "bounds_read" boolean NOT NULL DEFAULT false;
