-- Reverse 0299. ORDER: roll the frontend back first; the newer builds mint and
-- read guest links.
--
-- LOSSY: every guest link is deleted, so every guest loses their way in. The
-- guests themselves and their place in a review round stay.
DROP FUNCTION IF EXISTS review_guest_link_organization(text);
DROP TABLE IF EXISTS "review_guest_links";
ALTER TABLE "review_guests" DROP CONSTRAINT IF EXISTS review_guests_tenant_key;
