# shellcheck shell=bash
# Migration 0164: the research plan's stored keys and values become English, and
# the DOWN.
#
# On a database of its own, migrated to whatever precedes 0164. A plan preview
# whose fence holds the old keys and values (and prose OUTSIDE the fence that
# mentions the same words), the reader's `approve {…}` reply as a user message
# and as the card's stored answer, a task, a standing task and a run that froze
# the reader's documents, and a Büroablage proposal whose payload names its
# shelf. The up rewrites the fence and the reply as text (nothing else in the
# message), the documents' keys, the payloads and the CHECK that reads them; a
# second run changes nothing; the down restores the bytes; the up re-applies
# twice.
echo "==> verifying the 0164 plan names and their down migration on grid_plannames"
migrate_before grid_plannames 0164_plan_documents_english
sql_in grid_plannames <<'SQL'
INSERT INTO projects (id, organization_id, name, created_by, collection_name)
VALUES ('aaaaaaaa-0000-4000-8000-000000000163', 'org_0163', 'Plan 0164', 'user_1', 'proj_0163');
INSERT INTO conversations (id, organization_id, created_by, project_id) VALUES ('s_0163', 'org_0163', 'user_1', 'aaaaaaaa-0000-4000-8000-000000000163');
INSERT INTO messages (id, conversation_id, organization_id, role, content, metadata) VALUES
  ('a0000000-0000-4000-8000-000000000263', 's_0163', 'org_0163', 'assistant',
   E'**Research Plan Preview**\n\nDie grundlage ist unklar: "grundlage": kein Schluessel hier.\n\n```plan_json\n{"title": "Pruefung \\"grundlage\\": x", "sections": ["A"], "genre": "pruefbericht", "depth": "kurzpruefung", "grundlage": ["Einreichplan.pdf"], "ausgeschlossen": [], "unterlagen": [{"name": "Einreichplan.pdf"}]}\n```\n\n---\nReply **approve**',
   NULL),
  ('a0000000-0000-4000-8000-000000000264', 's_0163', 'org_0163', 'user',
   'approve {"sections":["A"],"genre":"aktenvermerk","depth":"gutachten","grundlage":["a.pdf"],"ausgeschlossen":["b.pdf"],"data_sources":["knowledge_base"]}', NULL),
  ('a0000000-0000-4000-8000-000000000265', 's_0163', 'org_0163', 'assistant', 'Plan', '{"promptState": {"response": "approve {\"genre\":\"vergleich\",\"grundlage\":[]}", "respondedAt": "2026-01-01T00:00:00.000Z"}}'),
  ('a0000000-0000-4000-8000-000000000266', 's_0163', 'org_0163', 'assistant', E'Ein ```plan_json\n{"genre": "report", "basis": []}\n```', NULL),
  ('a0000000-0000-4000-8000-000000000267', 's_0163', 'org_0163', 'user', 'Bitte "grundlage": pruefen, genre pruefbericht', NULL);
INSERT INTO tasks (id, organization_id, project_id, kind, title, plan, requester_user_id) VALUES
  ('eeeeeeee-0000-4000-8000-000000000163', 'org_0163', 'aaaaaaaa-0000-4000-8000-000000000163', 'document', 'Dokument',
   '{"prompt": "x", "skill": {}, "dataSources": null, "documents": {"grundlage": [{"name": "a.pdf", "shelf": "project"}], "ausgeschlossen": [{"name": "b.pdf"}]}}', 'user_1'),
  ('eeeeeeee-0000-4000-8000-000000000164', 'org_0163', 'aaaaaaaa-0000-4000-8000-000000000163', 'document', 'Ohne',
   '{"prompt": "x", "skill": {}, "dataSources": null}', 'user_1');
INSERT INTO task_definitions (organization_id, project_id, kind, title, plan, requester_user_id, trigger) VALUES
  ('org_0163', 'aaaaaaaa-0000-4000-8000-000000000163', 'document', 'Dokument',
   '{"prompt": "x", "skill": {}, "dataSources": null, "documents": {"grundlage": [{"name": "a.pdf"}], "ausgeschlossen": []}}', 'user_1', 'manual');
INSERT INTO task_runs (organization_id, project_id, kind, title, plan, requester_user_id, trigger, status, skill_snapshot) VALUES
  ('org_0163', 'aaaaaaaa-0000-4000-8000-000000000163', 'document', 'Dokument',
   '{"prompt": "x", "skill": {}, "dataSources": null, "documents": {"grundlage": [], "ausgeschlossen": [{"name": "c.pdf"}]}}', 'user_1', 'delegated', 'succeeded', '{}');
INSERT INTO proposed_changes (id, organization_id, project_id, scope, kind, payload, proposed_by_kind, on_behalf_of) VALUES
  ('c1c1c1c1-0000-4000-8000-000000000163', 'org_0163', NULL, 'archiv', 'file_operation',
   '{"operation": "move", "operations": [{"document": "a.pdf", "source": "buero", "target_folder": "x"}, {"document": "b.pdf", "source": "buero"}]}', 'piloti', 'user_1'),
  ('c1c1c1c1-0000-4000-8000-000000000164', 'org_0163', 'aaaaaaaa-0000-4000-8000-000000000163', 'project', 'file_operation',
   '{"operation": "move", "operations": [{"document": "c.pdf", "source": "projekt", "target_folder": "x"}]}', 'piloti', 'user_1');
SQL
PLAN_0163="SELECT md5(coalesce((SELECT string_agg(content, '|' ORDER BY id) FROM messages WHERE id <> 'a0000000-0000-4000-8000-000000000266'), '') || (SELECT string_agg(coalesce(metadata::text, '-'), '|' ORDER BY id) FROM messages) || (SELECT string_agg(plan::text, '|' ORDER BY title, id) FROM tasks) || (SELECT string_agg(plan::text, '|') FROM task_definitions) || (SELECT string_agg(plan::text, '|') FROM task_runs) || (SELECT string_agg(payload::text, '|' ORDER BY id) FROM proposed_changes))"
BEFORE_0163=$($PGBIN/psql -h "$WORKDIR" -p "$PORT" -U grid_app_owner -d grid_plannames -tAc "$PLAN_0163")
apply_in grid_plannames 0164_plan_documents_english.sql
check_in grid_plannames "SELECT content FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000263'" $'**Research Plan Preview**\n\nDie grundlage ist unklar: "grundlage": kein Schluessel hier.\n\n```plan_json\n{"title": "Pruefung \\"grundlage\\": x", "sections": ["A"], "genre": "inspection_report", "depth": "quick_check", "basis": ["Einreichplan.pdf"], "excluded": [], "documents": [{"name": "Einreichplan.pdf"}]}\n```\n\n---\nReply **approve**' "0164 rewrites the keys and values inside the fence and nothing outside it, nor an escaped quote inside a title"
check_in grid_plannames "SELECT content FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000264'" 'approve {"sections":["A"],"genre":"file_note","depth":"expert_report","basis":["a.pdf"],"excluded":["b.pdf"],"data_sources":["knowledge_base"]}' "0164 rewrites an approval reply"
check_in grid_plannames "SELECT metadata #>> '{promptState,response}' FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000265'" 'approve {"genre":"comparison","basis":[]}' "0164 rewrites the answered card's reply"
check_in grid_plannames "SELECT content FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000266'" $'Ein ```plan_json\n{"genre": "report", "basis": []}\n```' "0164 leaves a plan that is already English"
check_in grid_plannames "SELECT content FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000267'" 'Bitte "grundlage": pruefen, genre pruefbericht' "0164 leaves a message that has neither a fence nor an approval"
check_in grid_plannames "SELECT (plan -> 'documents')::text FROM tasks WHERE id = 'eeeeeeee-0000-4000-8000-000000000163'" '{"basis": [{"name": "a.pdf", "shelf": "project"}], "excluded": [{"name": "b.pdf"}]}' "0164 renames the keys of a task's documents"
check_in grid_plannames "SELECT (plan ? 'documents')::text FROM tasks WHERE id = 'eeeeeeee-0000-4000-8000-000000000164'" "false" "0164 does not invent documents on a task that named none"
check_in grid_plannames "SELECT ((SELECT plan -> 'documents' FROM task_definitions)::text) || ((SELECT plan -> 'documents' FROM task_runs)::text)" '{"basis": [{"name": "a.pdf"}], "excluded": []}{"basis": [], "excluded": [{"name": "c.pdf"}]}' "0164 renames the keys on a standing task and on a run"
check_in grid_plannames "SELECT (payload #>> '{operations,0,source}') || ',' || (payload #>> '{operations,1,source}') FROM proposed_changes WHERE id = 'c1c1c1c1-0000-4000-8000-000000000163'" "office,office" "0164 rewrites a Büroablage proposal's sources"
check_in grid_plannames "SELECT payload #>> '{operations,0,source}' FROM proposed_changes WHERE id = 'c1c1c1c1-0000-4000-8000-000000000164'" "project" "0164 rewrites a project proposal's source"
refused_in grid_plannames "INSERT INTO proposed_changes (organization_id, project_id, scope, kind, payload, proposed_by_kind, on_behalf_of) VALUES ('org_0163', NULL, 'archiv', 'file_operation', '{\"operation\": \"move\", \"operations\": [{\"document\": \"x.pdf\", \"source\": \"buero\"}]}', 'piloti', 'user_1')" "proposed_changes_archiv_move" "the CHECK still accepts the old source"
check_in grid_plannames "SELECT convalidated::text FROM pg_constraint WHERE conname = 'proposed_changes_archiv_move' AND conrelid = 'proposed_changes'::regclass" "true" "the CHECK is validated"
sql_in grid_plannames <<'SQL'
INSERT INTO proposed_changes (organization_id, project_id, scope, kind, payload, proposed_by_kind, on_behalf_of) VALUES
  ('org_0163', NULL, 'archiv', 'file_operation', '{"operation": "move", "operations": [{"document": "x.pdf", "source": "office"}]}', 'piloti', 'user_1');
SQL
sql_in grid_plannames <<'SQL'
DELETE FROM proposed_changes WHERE payload #>> '{operations,0,document}' = 'x.pdf';
SQL
AFTER_ONCE_0163=$($PGBIN/psql -h "$WORKDIR" -p "$PORT" -U grid_app_owner -d grid_plannames -tAc "$PLAN_0163")
apply_in grid_plannames 0164_plan_documents_english.sql
check_in grid_plannames "$PLAN_0163" "$AFTER_ONCE_0163" "0164 changes nothing the second time"
apply_in grid_plannames 0164_plan_documents_english.down.sql
check_in grid_plannames "$PLAN_0163" "$BEFORE_0163" "down restores every stored byte of what the migration took"
refused_in grid_plannames "INSERT INTO proposed_changes (organization_id, project_id, scope, kind, payload, proposed_by_kind, on_behalf_of) VALUES ('org_0163', NULL, 'archiv', 'file_operation', '{\"operation\": \"move\", \"operations\": [{\"document\": \"x.pdf\", \"source\": \"office\"}]}', 'piloti', 'user_1')" "proposed_changes_archiv_move" "down put the CHECK back on the old source"
apply_in grid_plannames 0164_plan_documents_english.sql
apply_in grid_plannames 0164_plan_documents_english.sql
check_in grid_plannames "$PLAN_0163" "$AFTER_ONCE_0163" "0164 re-applies, twice"
echo "==> 0164 plan names and down migration verified"
