# shellcheck shell=bash
# Migration 0169: English names for the builtin skills, and the DOWN.
#
# On a database of its own, migrated to whatever precedes 0169. An
# organization's decision about a playbook follows the rename, a clone that kept
# the builtin's name keeps shadowing it, a job and a standing task keep naming
# the skill, and a slash token inside a path is not one.
echo "==> verifying the 0169 skill names and their down migration on grid_skill_names"
migrate_before grid_skill_names 0169_skill_names
sql_in grid_skill_names <<'SQL'
INSERT INTO projects (id, organization_id, name, created_by, collection_name)
VALUES ('aaaaaaaa-0000-4000-8000-000000000168', 'org_0169', 'Skills 0169', 'user_1', 'proj_0169');
INSERT INTO platform_skills (name, description, body, created_by) VALUES
  ('einreichcheck', 'd', 'b', 'platform'),
  ('brandschutz', 'd', 'b', 'platform'),
  ('fire-safety', 'd', 'b', 'platform');
INSERT INTO curated_skill_activations (organization_id, skill_name, enabled, updated_by) VALUES
  ('org_0169', 'einreichcheck', false, 'user_1'),
  ('org_0169', 'bestand', true, 'user_1'),
  ('org_0169', 'brandschutz', true, 'user_1'),
  ('org_0169', 'fire-safety', false, 'user_2');
INSERT INTO skills (organization_id, name, description, body, origin, cloned_from, created_by) VALUES
  ('org_0169', 'einreichcheck', 'd', 'b', 'platform-clone', 'einreichcheck', 'user_1'),
  ('org_0169', 'bestand', 'd', 'b', 'platform-clone', 'bestand', 'user_1'),
  ('org_0169', 'existing-building', 'd', 'b', 'org', NULL, 'user_1'),
  ('org_0169', 'brandschutz-check', 'd', 'b', 'platform-clone', 'brandschutz', 'user_1'),
  ('org_0169', 'hausregeln', 'd', 'b', 'org', NULL, 'user_1');
INSERT INTO jobs (id, project_id, organization_id, name, prompt, skill_name, skill_snapshot, output, enabled, schedule_timezone, created_by)
VALUES
  ('bbbbbbbb-0000-4000-8000-000000000168', 'aaaaaaaa-0000-4000-8000-000000000168', 'org_0169', 'Wöchentlich', '/einreichcheck bis Freitag; Ablage /brandschutz/eg bleibt', 'einreichcheck',
   '{"name":"einreichcheck","description":"d","body":"b","metadata":{},"origin":"platform"}', 'chat', true, 'UTC', 'user_1'),
  ('bbbbbbbb-0000-4000-8000-000000000169', 'aaaaaaaa-0000-4000-8000-000000000168', 'org_0169', 'Ohne Skill', 'Prüfe den Bestand', NULL, NULL, 'chat', true, 'UTC', 'user_1');
INSERT INTO task_definitions (organization_id, project_id, kind, title, plan, requester_user_id, trigger) VALUES
  ('org_0169', 'aaaaaaaa-0000-4000-8000-000000000168', 'compliance_check', 'Einreichcheck', '{"prompt":"Prüfe — /einreichcheck.","skill":{"name":"einreichcheck"},"dataSources":null}', 'user_1', 'manual');
SQL
apply_in grid_skill_names 0169_skill_names.sql
check_in grid_skill_names "SELECT string_agg(name, ',' ORDER BY name) FROM platform_skills" "fire-safety,submission-check" "0169 renames the platform skills, and the one that existed under both names keeps the new one"
check_in grid_skill_names "SELECT string_agg(skill_name || ':' || enabled::text || ':' || updated_by, ',' ORDER BY skill_name) FROM curated_skill_activations" "existing-building:true:user_1,fire-safety:false:user_2,submission-check:false:user_1" "0169 carries an organization's decision over to the new name"
check_in grid_skill_names "SELECT string_agg(name || '<' || coalesce(cloned_from, '-'), ',' ORDER BY name) FROM skills" "bestand<existing-building,brandschutz-check<fire-safety,existing-building<-,hausregeln<-,submission-check<submission-check" "0169 renames a clone that kept the builtin's name (unless the organization already has the new one, as with bestand) and repoints cloned_from"
check_in grid_skill_names "SELECT coalesce(skill_name, '-') || '|' || coalesce(skill_snapshot ->> 'name', '-') || '|' || prompt FROM jobs WHERE name = 'Wöchentlich'" "submission-check|submission-check|/submission-check bis Freitag; Ablage /brandschutz/eg bleibt" "0169 renames a job's skill and its slash token, and not a path"
check_in grid_skill_names "SELECT prompt FROM jobs WHERE name = 'Ohne Skill'" "Prüfe den Bestand" "0169 leaves the words of a prompt alone"
check_in grid_skill_names "SELECT (plan ->> 'prompt') || '|' || (plan #>> '{skill,name}') FROM task_definitions" "Prüfe — /submission-check.|submission-check" "0169 renames the skill of a standing task"
apply_in grid_skill_names 0169_skill_names.down.sql
check_in grid_skill_names "SELECT string_agg(name, ',' ORDER BY name) FROM platform_skills" "brandschutz,einreichcheck" "down restores the platform skill names (the new-only duplicate is the loss)"
check_in grid_skill_names "SELECT string_agg(skill_name, ',' ORDER BY skill_name) FROM curated_skill_activations" "bestand,brandschutz,einreichcheck" "down restores the activations"
check_in grid_skill_names "SELECT skill_name || '|' || prompt FROM jobs WHERE name = 'Wöchentlich'" "einreichcheck|/einreichcheck bis Freitag; Ablage /brandschutz/eg bleibt" "down restores a job's skill and slash token"
apply_in grid_skill_names 0169_skill_names.sql
apply_in grid_skill_names 0169_skill_names.sql
check_in grid_skill_names "SELECT skill_name FROM jobs WHERE name = 'Wöchentlich'" "submission-check" "0169 re-applies, twice"
echo "==> 0169 skill names and down migration verified"
