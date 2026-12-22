# shellcheck shell=bash
# Migration 0278: the platform skills are seeded as published `always` folders
# (ADR-0206); a decision about a dropped builtin goes, and a task definition
# that attached one runs as its prompt or gets office-pdf.
echo "==> verifying the 0278 platform skill seed and its down migration on sf_0278"
migrate_before sf_0278 0278_seed_platform_skills
sql_in sf_0278 <<'SQL'
INSERT INTO projects (id, organization_id, name, created_by, collection_name)
VALUES ('aaaaaaaa-0000-4000-8000-000000000278', 'org_0278', 'Skills 0278', 'user_1', 'proj_0278');
INSERT INTO curated_skill_activations (organization_id, skill_name, enabled, updated_by) VALUES
  ('org_0278', 'office-pdf-charts', true, 'user_1'),
  ('org_0278', 'fire-safety', true, 'user_1'),
  ('org_0278', 'requirement-check', false, 'user_1'),
  ('org_0278', 'house-offer', true, 'user_1');
INSERT INTO task_definitions (organization_id, project_id, kind, title, plan, requester_user_id, trigger) VALUES
  ('org_0278', 'aaaaaaaa-0000-4000-8000-000000000278', 'agent', 'charts', '{"prompt":"x","skill":{"name":"office-html-pdf","body":"old","origin":"platform"},"dataSources":null}', 'user_1', 'manual'),
  ('org_0278', 'aaaaaaaa-0000-4000-8000-000000000278', 'agent', 'check', '{"prompt":"x","skill":{"name":"requirement-check","body":"old","origin":"platform"},"dataSources":null}', 'user_1', 'manual'),
  ('org_0278', 'aaaaaaaa-0000-4000-8000-000000000278', 'agent', 'own', '{"prompt":"x","skill":{"name":"requirement-check","body":"ours","origin":"org"},"dataSources":null}', 'user_1', 'manual'),
  ('org_0278', 'aaaaaaaa-0000-4000-8000-000000000278', 'agent', 'plain', '{"prompt":"x","skill":{},"dataSources":null}', 'user_1', 'manual');
SQL
apply_in sf_0278 0278_seed_platform_skills.sql
apply_in sf_0278 0278_seed_platform_skills.sql   # up twice: idempotent
check_in sf_0278 "SELECT string_agg(name, ',' ORDER BY name) FROM platform_skills WHERE published AND delivery = 'always' AND created_by = 'migration'" \
  "excalidraw-sketch,execute,ifc-spatial-reasoning,office-design,office-excel,office-pdf,office-powerpoint,office-word" "0278 seeds the eight skills published and always"
check_in sf_0278 "SELECT count(*) FROM platform_skill_files" "45" "0278 seeds every file of every folder, once"
check_in sf_0278 "SELECT count(*) FROM platform_skill_files WHERE sha256 <> encode(sha256(content), 'hex') OR size <> octet_length(content)" "0" "0278: each file's sha256 and size describe its content"
check_in sf_0278 "SELECT count(*) FROM platform_skills JOIN (SELECT skill_id, encode(sha256(convert_to(string_agg(path || ':' || sha256, E'\n' ORDER BY convert_to(path, 'UTF8')), 'UTF8')), 'hex') AS revision FROM platform_skill_files GROUP BY skill_id) AS folder ON folder.skill_id = platform_skills.id AND folder.revision = platform_skills.revision" \
  "8" "0278: each revision is sha256 over the sorted path:sha256 lines of its files"
check_in sf_0278 "SELECT revision FROM platform_skills WHERE name = 'execute'" "d7a3e48db8c10aee3867afb645dbe00633f7b6f977b8370d7c0b297a354ad996" "0278: execute carries the revision folder.ts computed"
check_in sf_0278 "SELECT count(*) FROM platform_skill_audit WHERE actor = 'migration' AND action = 'import'" "8" "0278 audits each seed once, however often it runs"
check_in sf_0278 "SELECT string_agg(skill_name, ',') FROM curated_skill_activations" "house-offer" "0278 drops the decisions about dropped builtins and their old names"
check_in sf_0278 "SELECT string_agg(title || ':' || coalesce(plan #>> '{skill,name}', '-') || ':' || coalesce(plan #>> '{skill,origin}', '-'), ',' ORDER BY title) FROM task_definitions" \
  "charts:office-pdf:platform,check:-:-,own:requirement-check:org,plain:-:-" "0278 maps the PDF skills to office-pdf, detaches the other dropped builtins and keeps an office's own skill"
check_in sf_0278 "SELECT (SELECT plan #>> '{skill,body}' FROM task_definitions WHERE title = 'charts') = (SELECT body FROM platform_skills WHERE name = 'office-pdf')" "t" "0278: the mapped definition carries office-pdf's body"
sql_in sf_0278 <<<"UPDATE platform_skills SET revision = 'stale' WHERE name = 'execute';"
refused_in sf_0278 "$(sed -n '/^DO \$\$$/,$p' migrations/0278_seed_platform_skills.sql)" "not seeded as published always folders with their revision: execute" "0278 raises when a seeded skill is not as expected"
apply_in sf_0278 0278_seed_platform_skills.down.sql
check_in sf_0278 "SELECT count(*) FROM platform_skills" "0" "0278 down removes the seeded skills"
check_in sf_0278 "SELECT count(*) FROM platform_skill_files" "0" "0278 down removes their files"
apply_in sf_0278 0278_seed_platform_skills.sql
check_in sf_0278 "SELECT count(*) FROM platform_skills" "8" "0278 applies again after its down"
echo "==> 0278 platform skill seed and its down migration verified"
