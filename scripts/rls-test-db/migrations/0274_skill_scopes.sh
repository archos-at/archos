# shellcheck shell=bash
# Migration 0274: a skill is held by a person, the office or a project
# (ADR-0203). A row that existed is the office's; a personal row is read by its
# owner only; a project row names a project of its own organization; the down
# refuses while a personal or project skill exists.
echo "==> verifying the 0274 skill scopes and their down migration on sk_0274"
migrate_before sk_0274 0274_skill_scopes
P274="aaaaaaaa-0000-4000-8000-000000000274"
SKILL274="INSERT INTO skills (organization_id, name, description, body, created_by, scope, project_id, owner_user_id) VALUES"
sql_in sk_0274 <<SQL
INSERT INTO projects (id, organization_id, name, created_by, collection_name) VALUES ('$P274', 'org_0274', 'Skills 0274', 'user_a', 'proj_0274');
INSERT INTO skills (organization_id, name, description, body, created_by) VALUES ('org_0274', 'site-visit', 'd', 'b', 'user_a');
SQL
apply_in sk_0274 0274_skill_scopes.sql
apply_in sk_0274 0274_skill_scopes.sql   # up twice: idempotent
check_in sk_0274 "SELECT scope FROM skills WHERE name = 'site-visit'" "organization" "0274: a skill that existed is the office's"
sql_in sk_0274 <<SQL
$SKILL274 ('org_0274', 'site-visit', 'd', 'b', 'user_a', 'user', NULL, 'user_a'),
          ('org_0274', 'site-visit', 'd', 'b', 'user_a', 'project', '$P274', NULL);
SQL
refused_in sk_0274 "$SKILL274 ('org_0274', 'loose', 'd', 'b', 'user_a', 'user', NULL, NULL)" "skills_scope_holder" "0274: a personal skill without its owner"
refused_in sk_0274 "$SKILL274 ('org_0274', 'site-visit', 'd', 'b', 'user_a', 'organization', NULL, NULL)" "idx_skills_org_name" "0274: a second office skill of one name"
refused_in sk_0274 "$SKILL274 ('org_other', 'stray', 'd', 'b', 'user_a', 'project', '$P274', NULL)" "skills_project_fk" "0274: a project skill naming another organization's project"
SEEN274() {
  runtime_in sk_0274 -qtA -v ON_ERROR_STOP=1 \
    -c "BEGIN" -c "SELECT set_config('app.organization_id', 'org_0274', true), set_config('app.user_id', '$1', true)" \
    -c "SELECT string_agg(scope, ',' ORDER BY scope) FROM skills" -c "COMMIT" | sed -n '2p'
}
for pair in "user_a:organization,project,user" "user_b:organization,project"; do
  GOT274="$(SEEN274 "${pair%%:*}")"
  if [ "$GOT274" != "${pair#*:}" ]; then
    echo "MIGRATION ASSERTION FAILED on sk_0274: ${pair%%:*} reads skills '$GOT274', expected '${pair#*:}'" >&2
    exit 1
  fi
done
DOWN274="$(<migrations/0274_skill_scopes.down.sql)"
refused_in sk_0274 "$DOWN274" "personal or project skills exist" "0274 down: a personal or project skill stops the rollback"
sql_in sk_0274 <<<"DELETE FROM skills WHERE scope <> 'organization';"
apply_in sk_0274 0274_skill_scopes.down.sql
check_in sk_0274 "SELECT count(*) FROM information_schema.columns WHERE table_name = 'skills' AND column_name IN ('scope', 'project_id', 'owner_user_id')" "0" "0274 down drops the holder columns while every skill is the office's"
apply_in sk_0274 0274_skill_scopes.sql
check_in sk_0274 "SELECT count(*) FROM skills WHERE scope = 'organization'" "1" "0274 applies again after its down"
echo "==> 0274 skill scopes and their down migration verified"
