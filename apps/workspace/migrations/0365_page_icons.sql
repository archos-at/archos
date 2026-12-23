-- 0365: the sign a page is known by, one emoji.
--
-- Locks: ACCESS EXCLUSIVE on `pages` until the commit. The column has no
-- default, so no row is rewritten; the check reads the rows once.
ALTER TABLE "pages" ADD COLUMN IF NOT EXISTS "icon" text;
--> statement-breakpoint
ALTER TABLE "pages" DROP CONSTRAINT IF EXISTS pages_icon_is_short;
--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT pages_icon_is_short CHECK ("icon" IS NULL OR char_length("icon") BETWEEN 1 AND 32);
