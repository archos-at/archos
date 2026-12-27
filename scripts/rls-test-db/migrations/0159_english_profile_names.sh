# shellcheck shell=bash
# Migrations 0159 to 0162: the project profile's names in English, and their DOWNs.
#
# On a database of its own, migrated to what precedes 0159, with a project whose
# profile, prompt view, dismissed values, building bindings, proposed patch and
# permit record all hold the German names. Each migration rewrites its own table;
# a second run changes nothing; the down restores the German names.
echo "==> verifying the 0159-0162 English profile names and their down migrations on grid_profile_names"
migrate_before grid_profile_names 0159_english_profile_names
sql_in grid_profile_names <<'SQL'
INSERT INTO projects (id, organization_id, name, created_by, collection_name, profile, profile_prompt_view, profile_version) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000159', 'org_0159', 'Haus Wien', 'user_1', 'proj_0159',
   '{"facts":{"bundesland":{"value":"wien","confidence":"confirmed","source":"onboarding","updatedAt":"x"},
              "nutzungen@bw1":{"value":["wohnen","buero"],"confidence":"confirmed","source":"onboarding","updatedAt":"x"},
              "wohneinheiten@bw1@wohnen":{"value":4,"confidence":"confirmed","source":"onboarding","updatedAt":"x"},
              "gebaeudeklasse@bw1":{"value":3,"confidence":"confirmed","source":"derivation","updatedAt":"x",
                "evidence":[{"kind":"derivation","rule":"gebaeudeklasse","inputs":[{"key":"geschosse_oberirdisch@bw1","value":3},{"key":"nutzungen@bw1","value":["wohnen"]}]}]},
              "bauweise@bw1":{"value":["holzbau","offen"],"confidence":"confirmed","source":"onboarding","updatedAt":"x"},
              "project_name":{"value":"Haus","confidence":"confirmed","source":"onboarding","updatedAt":"x"},
              "agent_key":{"value":"wien","confidence":"confirmed","source":"onboarding","updatedAt":"x"}},
     "goals":{}, "unknowns":["bgf_oberirdisch@bw1"],
     "assumptions":{"erschliessung":{"value":"ja","confidence":"assumed","source":"onboarding","updatedAt":"x"}}}',
   E'PROJECT_CONTEXT v1\n\nconfirmed:\n- bundesland=wien\n- nutzungen@bw1=wohnen,buero\n- agent_key=wien\n\nunknown:\n- bgf_oberirdisch@bw1\n\nassumptions:\n- erschliessung=ja', 5),
  ('bbbbbbbb-0000-4000-8000-000000000159', 'org_0159', 'Leer', 'user_1', 'proj_0159b',
   '{"facts":{},"goals":{},"unknowns":[],"assumptions":{}}', NULL, 1);
INSERT INTO documents (id, organization_id, created_by, filename, storage_key, collection_name, status, scope, project_id) VALUES
  ('d1d1d1d1-0000-4000-8000-000000000159', 'org_0159', 'user_1', 'a.pdf', 'k/0159/a', 'proj_0159', 'completed', 'project', 'aaaaaaaa-0000-4000-8000-000000000159'),
  ('d2d2d2d2-0000-4000-8000-000000000159', 'org_0159', 'user_1', 'b.pdf', 'k/0159/b', 'proj_0159', 'completed', 'project', 'aaaaaaaa-0000-4000-8000-000000000159');
INSERT INTO document_roles (organization_id, project_id, document_id, role, scope_instance_id, created_by) VALUES
  ('org_0159', 'aaaaaaaa-0000-4000-8000-000000000159', 'd1d1d1d1-0000-4000-8000-000000000159', 'drawing', 'bw1', 'user_1'),
  ('org_0159', 'aaaaaaaa-0000-4000-8000-000000000159', 'd2d2d2d2-0000-4000-8000-000000000159', 'drawing', 'bw2', 'user_1'),
  ('org_0159', 'aaaaaaaa-0000-4000-8000-000000000159', 'd2d2d2d2-0000-4000-8000-000000000159', 'drawing', 'bldg2', 'user_1'),
  ('org_0159', 'aaaaaaaa-0000-4000-8000-000000000159', 'd2d2d2d2-0000-4000-8000-000000000159', 'site_plan', NULL, 'user_1');
INSERT INTO project_intakes (organization_id, project_id, created_by, dismissed, location) VALUES
  ('org_0159', 'aaaaaaaa-0000-4000-8000-000000000159', 'user_1',
   '[{"key":"bundesland","value":"niederoesterreich"},{"key":"nutzungen@bw1","value":["wohnen"]}]',
   '{"bundesland":"tirol","gemeinde":"Innsbruck","lat":47.2}');
INSERT INTO proposed_changes (id, organization_id, project_id, scope, kind, payload, proposed_by_kind, on_behalf_of) VALUES
  ('e1e1e1e1-0000-4000-8000-000000000159', 'org_0159', 'aaaaaaaa-0000-4000-8000-000000000159', 'project', 'project_profile',
   '{"title":"t","patch":[{"op":"add","path":"/facts/bundesland","value":{"value":"tirol","confidence":"confirmed"}},
                          {"op":"replace","path":"/facts/nutzungen@bw1/value","value":["wohnen","buero"]},
                          {"op":"add","path":"/unknowns/-","value":"geschosse_oberirdisch@bw1"}]}', 'piloti', 'user_1'),
  ('e2e2e2e2-0000-4000-8000-000000000159', 'org_0159', 'aaaaaaaa-0000-4000-8000-000000000159', 'project', 'memory',
   '{"patch":[{"path":"/facts/bundesland"}]}', 'piloti', 'user_1');
INSERT INTO permit_records (id, organization_id, project_id, document_id, collection_name, file_name, kind, bundesland, model) VALUES
  ('f1f1f1f1-0000-4000-8000-000000000159', 'org_0159', 'aaaaaaaa-0000-4000-8000-000000000159', 'd1d1d1d1-0000-4000-8000-000000000159',
   'proj_0159', 'a.pdf', 'bewilligung', 'niederoesterreich', 'm');
SQL

PROFILE_0159="SELECT profile::text || ' v' || profile_version FROM projects WHERE id = 'aaaaaaaa-0000-4000-8000-000000000159'"
before_0159=$($PGBIN/psql -h "$WORKDIR" -p "$PORT" -U grid_app_owner -d grid_profile_names -tAc "$PROFILE_0159")
before_view_0159=$($PGBIN/psql -h "$WORKDIR" -p "$PORT" -U grid_app_owner -d grid_profile_names -tAc "SELECT profile_prompt_view FROM projects WHERE id = 'aaaaaaaa-0000-4000-8000-000000000159'")

apply_in grid_profile_names 0159_english_profile_names.sql
check_in grid_profile_names "SELECT string_agg(k, ',' ORDER BY k) FROM projects, jsonb_object_keys(profile->'facts') k WHERE id = 'aaaaaaaa-0000-4000-8000-000000000159'" \
  "agent_key,building_class@bldg1,construction_method@bldg1,dwelling_units@bldg1@residential,federal_state,project_name,uses@bldg1" \
  "0159 renames the fact keys, the building id and the use zone; a key it does not know stays"
check_in grid_profile_names "SELECT profile->'facts'->'federal_state'->>'value' || '|' || (profile->'facts'->'uses@bldg1'->>'value') || '|' || (profile->'facts'->'construction_method@bldg1'->>'value') || '|' || (profile->'facts'->'agent_key'->>'value') FROM projects WHERE id = 'aaaaaaaa-0000-4000-8000-000000000159'" \
  'vienna|["residential", "office"]|["timber", "open"]|wien' \
  "0159 renames the tokens under the key they sit under, and not the same word under a key it does not know"
check_in grid_profile_names "SELECT profile->'facts'->'building_class@bldg1'->'evidence'->0->>'rule' || '|' || (profile->'facts'->'building_class@bldg1'->'evidence'->0->'inputs'->0->>'key') || '|' || (profile->'facts'->'building_class@bldg1'->'evidence'->0->'inputs'->1->'value'->>0) FROM projects WHERE id = 'aaaaaaaa-0000-4000-8000-000000000159'" \
  "building_class|storeys_above_ground@bldg1|residential" "0159 renames a derivation's rule, its input keys and their values"
check_in grid_profile_names "SELECT profile->'unknowns'->>0 || '|' || (profile->'assumptions'->'servicing'->>'value') FROM projects WHERE id = 'aaaaaaaa-0000-4000-8000-000000000159'" \
  "gfa_above_ground@bldg1|yes" "0159 renames an unknown and an assumption (ja is yes only for servicing)"
check_in grid_profile_names "SELECT profile_prompt_view FROM projects WHERE id = 'aaaaaaaa-0000-4000-8000-000000000159'" \
  $'PROJECT_CONTEXT v1\n\nconfirmed:\n- federal_state=vienna\n- uses@bldg1=residential,office\n- agent_key=wien\n\nunknown:\n- gfa_above_ground@bldg1\n\nassumptions:\n- servicing=yes' \
  "0159 rewrites the prompt view the agent parses, line by line"
check_in grid_profile_names "SELECT profile_version FROM projects WHERE id = 'aaaaaaaa-0000-4000-8000-000000000159'" "6" "0159 bumps profile_version so an open wizard reloads"
check_in grid_profile_names "SELECT profile_version FROM projects WHERE id = 'bbbbbbbb-0000-4000-8000-000000000159'" "1" "0159 leaves a profile without German names alone"
apply_in grid_profile_names 0159_english_profile_names.sql
check_in grid_profile_names "SELECT profile_version FROM projects WHERE id = 'aaaaaaaa-0000-4000-8000-000000000159'" "6" "0159 re-applies without a second bump"

apply_in grid_profile_names 0160_english_intake_names.sql
check_in grid_profile_names "SELECT dismissed::text FROM project_intakes" \
  '[{"key": "federal_state", "value": "lower_austria"}, {"key": "uses@bldg1", "value": ["residential"]}]' "0160 renames a dismissed key and value"
check_in grid_profile_names "SELECT location::text FROM project_intakes" \
  '{"lat": 47.2, "federalState": "tyrol", "municipality": "Innsbruck"}' "0160 renames the location's fields and the Land's token"
apply_in grid_profile_names 0160_english_intake_names.sql

apply_in grid_profile_names 0161_english_building_ids.sql
check_in grid_profile_names "SELECT string_agg(coalesce(scope_instance_id, '-') || ':' || role, ',' ORDER BY scope_instance_id, role) FROM document_roles" \
  "bldg1:drawing,bldg2:drawing,-:site_plan" \
  "0161 renames the building id of a binding, and drops the German duplicate of a binding that already exists in English"
check_in grid_profile_names "SELECT payload->'patch'->0->>'path' || '|' || (payload->'patch'->0->'value'->>'value') || '|' || (payload->'patch'->1->>'path') || '|' || (payload->'patch'->2->>'value') FROM proposed_changes WHERE kind = 'project_profile'" \
  "/facts/federal_state|tyrol|/facts/uses@bldg1/value|storeys_above_ground@bldg1" "0161 renames a proposed profile patch's paths and values"
check_in grid_profile_names "SELECT payload::text FROM proposed_changes WHERE kind = 'memory'" '{"patch": [{"path": "/facts/bundesland"}]}' "0161 leaves a proposal of another kind alone"
apply_in grid_profile_names 0161_english_building_ids.sql
check_in grid_profile_names "SELECT count(*) FROM document_roles" "3" "0161 re-applies without losing a binding"

apply_in grid_profile_names 0162_permit_federal_state.sql
check_in grid_profile_names "SELECT bundesland || '|' || federal_state FROM permit_records" "niederoesterreich|lower_austria" "0162 backfills federal_state with the English token and keeps bundesland"
sql_in grid_profile_names <<'SQL'
INSERT INTO permit_records (organization_id, project_id, document_id, collection_name, file_name, kind, federal_state, model)
VALUES ('org_0159', 'aaaaaaaa-0000-4000-8000-000000000159', 'd2d2d2d2-0000-4000-8000-000000000159', 'proj_0159', 'b.pdf', 'bewilligung', 'styria', 'm');
SQL
check_in grid_profile_names "SELECT bundesland || '|' || federal_state FROM permit_records WHERE file_name = 'b.pdf'" "steiermark|styria" "0162: a new pod's write fills the old column, so an older pod reads it"
sql_in grid_profile_names <<<"UPDATE permit_records SET bundesland = 'tirol' WHERE file_name = 'a.pdf'"
check_in grid_profile_names "SELECT federal_state FROM permit_records WHERE file_name = 'a.pdf'" "tyrol" "0162: an older pod's write fills the new column"
apply_in grid_profile_names 0162_permit_federal_state.sql

apply_in grid_profile_names 0162_permit_federal_state.down.sql
check_in grid_profile_names "SELECT count(*) FROM information_schema.columns WHERE table_name = 'permit_records' AND column_name IN ('federal_state', 'bundesland')" "1" "0162 down drops the English column and keeps bundesland"
check_in grid_profile_names "SELECT string_agg(file_name || ':' || bundesland, ',' ORDER BY file_name) FROM permit_records" "a.pdf:tirol,b.pdf:steiermark" "0162 down leaves the German tokens, as the trigger kept them"
apply_in grid_profile_names 0161_english_building_ids.down.sql
check_in grid_profile_names "SELECT string_agg(coalesce(scope_instance_id, '-') || ':' || role, ',' ORDER BY scope_instance_id, role) FROM document_roles" "bw1:drawing,bw2:drawing,-:site_plan" "0161 down restores the bwN building ids"
check_in grid_profile_names "SELECT payload->'patch'->0->>'path' || '|' || (payload->'patch'->1->>'path') FROM proposed_changes WHERE kind = 'project_profile'" "/facts/bundesland|/facts/nutzungen@bw1/value" "0161 down restores the patch paths"
apply_in grid_profile_names 0160_english_intake_names.down.sql
check_in grid_profile_names "SELECT dismissed::text || location::text FROM project_intakes" \
  '[{"key": "bundesland", "value": "niederoesterreich"}, {"key": "nutzungen@bw1", "value": ["wohnen"]}]{"lat": 47.2, "gemeinde": "Innsbruck", "bundesland": "tirol"}' "0160 down restores the German dismissed values and location"
apply_in grid_profile_names 0159_english_profile_names.down.sql
check_in grid_profile_names "$PROFILE_0159" "${before_0159%% v*} v7" "0159 down restores the profile exactly (its version moves forward, never back)"
check_in grid_profile_names "SELECT profile_prompt_view FROM projects WHERE id = 'aaaaaaaa-0000-4000-8000-000000000159'" "$before_view_0159" "0159 down restores the prompt view exactly"
echo "==> 0159-0162 English profile names and down migrations verified"
