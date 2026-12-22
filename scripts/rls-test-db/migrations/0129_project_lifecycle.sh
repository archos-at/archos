# shellcheck shell=bash
# Migration 0129: the lifecycle state machine (ADR-0098), on the fully migrated
# database as the owner. A closed project keeps its Abschluss and a known
# outcome, a reopen keeps both for the next close, and a paused project still
# takes an insert; only a closed one refuses. project-status.integration.spec.ts
# above covers the rest of the CHECKs and the closed-project guard.
echo "==> verifying the 0129 project lifecycle on grid_app"
P129="id = 'aaaaaaaa-0000-4000-8000-000000000129'"
sql_in grid_app <<'SQL'
INSERT INTO projects (id, organization_id, name, created_by, collection_name, started_on)
VALUES ('aaaaaaaa-0000-4000-8000-000000000129', 'org_0129', 'Lifecycle 0129', 'user_1', 'proj_0129', '2031-03-01');
UPDATE projects SET status = 'closed', closed_at = '2031-06-15T10:00:00Z', closed_by = 'user_1', closed_outcome = 'completed', ended_on = '2031-06-01'
  WHERE id = 'aaaaaaaa-0000-4000-8000-000000000129';
SQL
refused_in grid_app "UPDATE projects SET ended_on = NULL WHERE $P129;" "projects_closed_outcome_check" "a closed project keeps its Abschluss"
refused_in grid_app "UPDATE projects SET closed_outcome = 'abandoned' WHERE $P129;" "projects_closed_outcome_check" "an outcome is completed or cancelled"
sql_in grid_app <<<"UPDATE projects SET status = 'active', closed_at = NULL, closed_by = NULL WHERE $P129;"
check_in grid_app "SELECT ended_on || ' ' || closed_outcome FROM projects WHERE $P129" "2031-06-01 completed" "a reopen keeps the Abschluss and the outcome for the next close"
refused_in grid_app "UPDATE projects SET status = 'paused' WHERE $P129;" "projects_paused_state_check" "a paused project carries its date"
sql_in grid_app <<<"UPDATE projects SET status = 'paused', paused_at = now() WHERE $P129;"
sql_in grid_app <<<"INSERT INTO project_folders (organization_id, project_id, name, path) VALUES ('org_0129', 'aaaaaaaa-0000-4000-8000-000000000129', 'Plaene', 'Plaene');"
sql_in grid_app <<<"DELETE FROM projects WHERE $P129;"
echo "==> 0129 project lifecycle verified"
