# shellcheck shell=bash
# Migrations 0125 and 0127: a cross-project record cannot end before it began,
# and the evidence a drafted decision was read from (ADR-0096) is an array when
# it is set.
echo "==> verifying the 0125 cross-project record and the 0127 memory evidence CHECKs on grid_cross_project"
migrate_until grid_cross_project 0127_project_memory_evidence
sql_in grid_cross_project <<'SQL'
INSERT INTO conversation_source_projects (organization_id, conversation_id, project_id)
VALUES ('org_0125', 's_xp_0125', 'aaaaaaaa-0000-4000-8000-000000000125');
INSERT INTO projects (id, organization_id, name, created_by, collection_name)
VALUES ('aaaaaaaa-0000-4000-8000-000000000127', 'org_0127', 'Evidenz', 'user_1', 'proj_0127');
INSERT INTO project_memory (scope, project_id, organization_id, kind, content, provenance_type, verification, evidence)
VALUES ('project', 'aaaaaaaa-0000-4000-8000-000000000127', 'org_0127', 'decision', 'Fassade hinterlüftet 0127', 'distillation', 'source_grounded',
        '[{"fileName": "Baubeschreibung.pdf", "page": "4"}]');
SQL
refused_in grid_cross_project "UPDATE conversation_source_projects SET last_at = first_at - interval '1 day' WHERE conversation_id = 's_xp_0125';" "conversation_source_projects_order" "a record cannot end before it began"
refused_in grid_cross_project "UPDATE project_memory SET evidence = '{\"fileName\": \"a.pdf\"}' WHERE organization_id = 'org_0127';" "project_memory_evidence_check" "evidence is an array when it is set"
echo "==> 0125 and 0127 CHECKs verified"
