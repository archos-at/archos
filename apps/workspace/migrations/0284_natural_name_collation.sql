-- 0284: a collation that orders names as people read them („Plan 2“ before
-- „Plan 10“, „Übersicht“ beside „Ubersicht“), so a level paged by name keeps
-- the order the explorer shows (`bff/documents/repository/levels.ts`).
CREATE COLLATION IF NOT EXISTS "natural_name" (provider = icu, locale = 'und-u-kn-true');
