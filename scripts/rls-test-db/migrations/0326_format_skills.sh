# shellcheck shell=bash
# Migration 0326: the format skills pdf, docx, xlsx, pptx and document-design
# replace the office-* skills in place, and every reference to an old name
# moves with it; the down gives the 0278 folders back under their old names.
echo "==> verifying the 0326 format skills and their down migration on sf_0326"
migrate_before sf_0326 0326_format_skills
sql_in sf_0326 <<'SQL'
INSERT INTO projects (id, organization_id, name, created_by, collection_name)
VALUES ('aaaaaaaa-0000-4000-8000-000000000326', 'org_0326', 'Skills 0326', 'user_1', 'proj_0326');
INSERT INTO curated_skill_activations (organization_id, skill_name, enabled, updated_by) VALUES
  ('org_0326', 'office-word', false, 'user_1'),
  ('org_0326', 'office-pdf', true, 'user_1'),
  ('org_0326', 'pdf', false, 'user_1');
INSERT INTO skills (organization_id, name, description, body, origin, cloned_from, created_by) VALUES
  ('org_0326', 'office-excel', 'd', 'ours', 'platform-clone', 'office-excel', 'user_1'),
  ('org_0326', 'excel-letters', 'd', 'ours', 'platform-clone', 'office-excel', 'user_1'),
  ('org_0326', 'office-design', 'd', 'ours', 'org', NULL, 'user_1');
INSERT INTO task_definitions (organization_id, project_id, kind, title, plan, requester_user_id, trigger) VALUES
  ('org_0326', 'aaaaaaaa-0000-4000-8000-000000000326', 'agent', 'report', '{"prompt":"Write it with /office-word and /office-pdf-charts","skill":{"name":"office-word","body":"old","origin":"platform"},"dataSources":null}', 'user_1', 'manual'),
  ('org_0326', 'aaaaaaaa-0000-4000-8000-000000000326', 'agent', 'own', '{"prompt":"x","skill":{"name":"office-design","body":"ours","origin":"org"},"dataSources":null}', 'user_1', 'manual');
SQL
apply_in sf_0326 0326_format_skills.sql
apply_in sf_0326 0326_format_skills.sql   # up twice: idempotent
check_in sf_0326 "SELECT string_agg(name, ',' ORDER BY name) FROM platform_skills WHERE published AND delivery = 'always'" \
  "document-design,docx,excalidraw-sketch,execute,ifc-spatial-reasoning,pdf,pptx,reading-drawings,xlsx" "0326 renames the office skills to the format skills and the brief"
check_in sf_0326 "SELECT count(*) FROM platform_skill_files f JOIN platform_skills s ON s.id = f.skill_id WHERE s.name IN ('execute', 'pdf', 'docx', 'xlsx', 'pptx', 'document-design')" "41" "0326 writes every file of the six folders, once"
check_in sf_0326 "SELECT count(*) FROM platform_skills JOIN (SELECT skill_id, encode(sha256(convert_to(string_agg(path || ':' || sha256, E'\n' ORDER BY convert_to(path, 'UTF8')), 'UTF8')), 'hex') AS revision FROM platform_skill_files GROUP BY skill_id) AS folder ON folder.skill_id = platform_skills.id AND folder.revision = platform_skills.revision" \
  "9" "0326: each revision is sha256 over the sorted path:sha256 lines of its files"
check_in sf_0326 "SELECT count(*) FROM platform_skill_files WHERE convert_from(content, 'UTF8') LIKE '%house-style%' AND is_text" "0" "0326: no seeded file names house-style"
check_in sf_0326 "SELECT count(DISTINCT skill_id) FROM platform_skill_audit WHERE skill_name = 'pdf' OR skill_name = 'office-pdf'" "1" "0326 keeps the audit history of the renamed row"
check_in sf_0326 "SELECT string_agg(skill_name || ':' || enabled, ',' ORDER BY skill_name) FROM curated_skill_activations" "docx:false,pdf:false" "0326 moves an office's decision and keeps the one it made about the new name"
check_in sf_0326 "SELECT string_agg(name || ':' || coalesce(cloned_from, '-'), ',' ORDER BY name) FROM skills" \
  "excel-letters:xlsx,office-design:-,xlsx:xlsx" "0326 renames a clone that kept the old name, points every clone at the new one and leaves an office's own skill"
check_in sf_0326 "SELECT string_agg(title || ':' || (plan #>> '{skill,name}') || ':' || (plan ->> 'prompt'), ',' ORDER BY title) FROM task_definitions" \
  "own:office-design:x,report:docx:Write it with /docx and /office-pdf-charts" "0326 moves an attached platform skill and a /token in the prompt, and leaves an office's own skill and a longer token"
check_in sf_0326 "SELECT (SELECT plan #>> '{skill,body}' FROM task_definitions WHERE title = 'report') = (SELECT body FROM platform_skills WHERE name = 'docx')" "t" "0326: the moved definition carries docx's body"
sql_in sf_0326 <<<"UPDATE platform_skills SET revision = 'stale' WHERE name = 'pptx';"
refused_in sf_0326 "$(awk '/^DO \$\$$/ {block = ""} {block = block $0 "\n"} END {printf "%s", block}' migrations/0326_format_skills.sql)" "not seeded as published always folders with their revision: pptx" "0326 raises when a seeded skill is not as expected"
apply_in sf_0326 0326_format_skills.down.sql
check_in sf_0326 "SELECT string_agg(name || ':' || revision, ',' ORDER BY name) FROM platform_skills WHERE name IN ('execute', 'office-pdf')" \
  "execute:d7a3e48db8c10aee3867afb645dbe00633f7b6f977b8370d7c0b297a354ad996,office-pdf:afcd9c9c2bbf792650f6e58e87b496b1c50675d3befe40d6391fc3b1d64f95a4" "0326 down gives the 0278 folders back"
check_in sf_0326 "SELECT string_agg(skill_name, ',' ORDER BY skill_name) FROM curated_skill_activations" "office-pdf,office-word" "0326 down moves the decisions back"
apply_in sf_0326 0326_format_skills.sql
check_in sf_0326 "SELECT count(*) FROM platform_skills WHERE name LIKE 'office-%'" "0" "0326 applies again after its down"
echo "==> 0326 format skills and their down migration verified"
