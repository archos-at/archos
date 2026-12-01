-- 0273: drop `project_folder_grants` (ADR-0088, retired by ADR-0097).
--
-- A folder's own list lives in WorkOS folder roles since migration 0128, and
-- `migrate-folder-grants-to-workos.ts` carried the role lists over on every
-- deploy from 2026-10 until 2026-12, long a no-op on dev and prod
-- (docs/audit/deploy-resources-2026-12.md). Its triggers went in 0128; the
-- table is the last of it. Compose installs that skipped every release since
-- 0128 carry their lists over from an older checkout before upgrading.
DROP TABLE IF EXISTS "project_folder_grants";
