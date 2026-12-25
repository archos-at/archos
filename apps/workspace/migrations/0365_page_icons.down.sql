-- Reverse 0365. Lossy: the signs people chose for their pages go.
ALTER TABLE "pages" DROP CONSTRAINT IF EXISTS pages_icon_is_short;
ALTER TABLE "pages" DROP COLUMN IF EXISTS "icon";
