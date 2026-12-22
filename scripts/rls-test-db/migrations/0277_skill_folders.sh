# shellcheck shell=bash
# Migration 0277: every platform skill is a folder (ADR-0206). An existing row
# gets the SKILL.md its columns spell and the revision folder.spec.ts computes
# for that file; `always` is admitted; the down maps it back to `offer`.
echo "==> verifying the 0277 skill folders and their down migration on sf_0277"
migrate_before sf_0277 0277_skill_folders
sql_in sf_0277 <<'SQL'
INSERT INTO platform_skills (name, description, body, metadata, created_by)
VALUES ('site-report', E'Line "one"\nline two', 'Body', '{"agents": "researcher"}', 'owner');
SQL
apply_in sf_0277 0277_skill_folders.sql
apply_in sf_0277 0277_skill_folders.sql   # up twice: idempotent
check_in sf_0277 "SELECT convert_from(content, 'UTF8') FROM platform_skill_files WHERE path = 'SKILL.md'" \
  "$(printf -- '---\nname: "site-report"\ndescription: "Line \\"one\\"\\nline two"\nmetadata: {"agents": "researcher"}\n---\n\nBody')" \
  "0277: a row's SKILL.md is built from its columns"
check_in sf_0277 "SELECT revision FROM platform_skills WHERE name = 'site-report'" \
  "c762819d510134db9bf52b0a35df8cdcae15390288b2ee333a5e92943386902b" "0277: the revision is sha256 over the sorted path:sha256 lines"
sql_in sf_0277 <<<"UPDATE platform_skills SET delivery = 'always' WHERE name = 'site-report';"
refused_in sf_0277 "UPDATE platform_skills SET delivery = 'standard'" "platform_skills_delivery_check" "0277: delivery admits offer and always only"
check_in sf_0277 "SELECT count(*) FROM pg_policies WHERE tablename IN ('platform_skill_files', 'platform_skill_audit')" "2" "0277: both new tables are platform tables"
check_in sf_0277 "SELECT has_table_privilege(rls_role('rw'), 'platform_skill_audit', 'SELECT')" "f" "0277: a tenant connection cannot read the skill audit, which names staff"
apply_in sf_0277 0277_skill_folders.down.sql
check_in sf_0277 "SELECT delivery FROM platform_skills WHERE name = 'site-report'" "offer" "0277 down maps always back to offer"
check_in sf_0277 "SELECT count(*) FROM information_schema.tables WHERE table_name IN ('platform_skill_files', 'platform_skill_audit')" "0" "0277 down drops the new tables"
apply_in sf_0277 0277_skill_folders.sql
check_in sf_0277 "SELECT count(*) FROM platform_skill_files" "1" "0277 applies again after its down"
echo "==> 0277 skill folders and their down migration verified"
