# shellcheck shell=bash
# Migration 0167: the task kind, the document roles and the BIM rule ids take
# English values, and the DOWN.
#
# On a database of its own, migrated to whatever precedes 0167. A role or a rule
# id that exists under both spellings for the same key (an older pod wrote the
# old one after the migration ran) keeps the new one. Nothing else moves.
echo "==> verifying the 0167 task, role and rule names and their down migration on grid_task_names"
migrate_before grid_task_names 0167_task_role_and_rule_names
sql_in grid_task_names <<'SQL'
INSERT INTO projects (id, organization_id, name, created_by, collection_name)
VALUES ('aaaaaaaa-0000-4000-8000-000000000166', 'org_0167', 'Namen 0167', 'user_1', 'proj_0167');
INSERT INTO documents (id, organization_id, created_by, filename, storage_key, collection_name, status, scope, project_id) VALUES
  ('d1d1d1d1-0000-4000-8000-000000000166', 'org_0167', 'user_1', 'plan.pdf', 'k/0167/plan', 'proj_0167', 'completed', 'project', 'aaaaaaaa-0000-4000-8000-000000000166'),
  ('d2d2d2d2-0000-4000-8000-000000000166', 'org_0167', 'user_1', 'modell.ifc', 'k/0167/modell', 'proj_0167', 'completed', 'project', 'aaaaaaaa-0000-4000-8000-000000000166');
INSERT INTO tasks (organization_id, project_id, kind, title, plan, requester_user_id) VALUES
  ('org_0167', 'aaaaaaaa-0000-4000-8000-000000000166', 'einreichcheck', 'Einreichcheck', '{"prompt":"x","skill":{},"dataSources":null}', 'user_1'),
  ('org_0167', 'aaaaaaaa-0000-4000-8000-000000000166', 'document', 'Dokument', '{"prompt":"x","skill":{},"dataSources":null}', 'user_1');
INSERT INTO task_definitions (organization_id, project_id, kind, title, plan, requester_user_id, trigger) VALUES
  ('org_0167', 'aaaaaaaa-0000-4000-8000-000000000166', 'einreichcheck', 'Einreichcheck', '{"prompt":"x","skill":{},"dataSources":null}', 'user_1', 'manual');
INSERT INTO task_runs (organization_id, project_id, kind, title, plan, requester_user_id, trigger, status, skill_snapshot) VALUES
  ('org_0167', 'aaaaaaaa-0000-4000-8000-000000000166', 'einreichcheck', 'Einreichcheck', '{"prompt":"x","skill":{},"dataSources":null}', 'user_1', 'delegated', 'succeeded', '{}'),
  ('org_0167', 'aaaaaaaa-0000-4000-8000-000000000166', 'compliance_check', 'Normprüfung', '{"prompt":"x","skill":{},"dataSources":null}', 'user_1', 'delegated', 'succeeded', '{}');
INSERT INTO document_roles (organization_id, project_id, document_id, role, scope_instance_id, created_by) VALUES
  ('org_0167', 'aaaaaaaa-0000-4000-8000-000000000166', 'd1d1d1d1-0000-4000-8000-000000000166', 'bebauungsplan', NULL, 'user_1'),
  ('org_0167', 'aaaaaaaa-0000-4000-8000-000000000166', 'd1d1d1d1-0000-4000-8000-000000000166', 'bestandsplan', 'b1', 'user_1'),
  ('org_0167', 'aaaaaaaa-0000-4000-8000-000000000166', 'd1d1d1d1-0000-4000-8000-000000000166', 'lageplan', NULL, 'user_1'),
  ('org_0167', 'aaaaaaaa-0000-4000-8000-000000000166', 'd1d1d1d1-0000-4000-8000-000000000166', 'site_plan', NULL, 'user_2');
INSERT INTO bim_models (id, organization_id, project_id, document_id, status)
VALUES ('f1f1f1f1-0000-4000-8000-000000000166', 'org_0167', 'aaaaaaaa-0000-4000-8000-000000000166', 'd2d2d2d2-0000-4000-8000-000000000166', 'completed');
INSERT INTO bim_check_confirmations (organization_id, project_id, rule_id, model_id, confirmed_by) VALUES
  ('org_0167', 'aaaaaaaa-0000-4000-8000-000000000166', 'oib2-feuerwiderstand-tragend', 'f1f1f1f1-0000-4000-8000-000000000166', 'user_1'),
  ('org_0167', 'aaaaaaaa-0000-4000-8000-000000000166', 'oib3-raumhoehe', 'f1f1f1f1-0000-4000-8000-000000000166', 'user_1'),
  ('org_0167', 'aaaaaaaa-0000-4000-8000-000000000166', 'oib4-tuer-durchgangsbreite', 'f1f1f1f1-0000-4000-8000-000000000166', 'user_1'),
  ('org_0167', 'aaaaaaaa-0000-4000-8000-000000000166', 'oib4-door-clear-width', 'f1f1f1f1-0000-4000-8000-000000000166', 'user_2');
SQL
apply_in grid_task_names 0167_task_role_and_rule_names.sql
check_in grid_task_names "SELECT string_agg(kind, ',' ORDER BY kind) FROM tasks" "document,submission_check" "0167 renames the kind on tasks"
check_in grid_task_names "SELECT string_agg(kind, ',') FROM task_definitions" "submission_check" "0167 renames the kind on task_definitions"
check_in grid_task_names "SELECT string_agg(kind, ',' ORDER BY kind) FROM task_runs" "compliance_check,submission_check" "0167 renames the kind on task_runs and leaves the others"
check_in grid_task_names "SELECT string_agg(role || ':' || coalesce(scope_instance_id, '-') || ':' || created_by, ',' ORDER BY role) FROM document_roles" "development_plan:-:user_1,existing_plans:b1:user_1,site_plan:-:user_2" "0167 renames the roles, and the binding that existed under both spellings keeps the new one"
check_in grid_task_names "SELECT string_agg(rule_id || ':' || confirmed_by, ',' ORDER BY rule_id) FROM bim_check_confirmations" "oib2-fire-resistance-load-bearing:user_1,oib3-room-height:user_1,oib4-door-clear-width:user_2" "0167 renames the rule ids, and the confirmation that existed under both spellings keeps the new one"
apply_in grid_task_names 0167_task_role_and_rule_names.down.sql
check_in grid_task_names "SELECT string_agg(kind, ',' ORDER BY kind) FROM tasks" "document,einreichcheck" "down restores the task kind"
check_in grid_task_names "SELECT string_agg(role, ',' ORDER BY role) FROM document_roles" "bebauungsplan,bestandsplan,lageplan" "down restores the roles"
check_in grid_task_names "SELECT string_agg(rule_id, ',' ORDER BY rule_id) FROM bim_check_confirmations" "oib2-feuerwiderstand-tragend,oib3-raumhoehe,oib4-tuer-durchgangsbreite" "down restores the rule ids"
apply_in grid_task_names 0167_task_role_and_rule_names.sql
apply_in grid_task_names 0167_task_role_and_rule_names.sql
check_in grid_task_names "SELECT string_agg(role, ',' ORDER BY role) FROM document_roles" "development_plan,existing_plans,site_plan" "0167 re-applies, twice"
echo "==> 0167 task, role and rule names and down migration verified"
