# shellcheck shell=bash
# Migration 0344: a proposal records the own shelf it was filed for, and only
# its proposer's, outside every project, as an operation of a chat.
echo "==> verifying the 0344 own-shelf record of a proposal, run twice and its down migration on sc_0344"
migrate_before sc_0344 0344_proposal_own_shelf
apply_in sc_0344 0344_proposal_own_shelf.sql
apply_in sc_0344 0344_proposal_own_shelf.sql   # up twice: idempotent
sql_in sc_0344 <<'SQL'
INSERT INTO projects (id, organization_id, name, created_by, collection_name)
VALUES ('aaaaaaaa-0000-4000-8000-000000000344', 'org_0344', 'Ablage 0344', 'user_1', 'proj_0344');
INSERT INTO conversations (id, organization_id, created_by) VALUES ('conv_0344', 'org_0344', 'user_1');
INSERT INTO proposed_changes (organization_id, project_id, scope, kind, payload, proposed_by_kind, on_behalf_of, origin_conversation_id, own_shelf_of)
VALUES ('org_0344', NULL, 'organization', 'operation', '{}', 'agent', 'user_1', 'conv_0344', 'user_1');
SQL
check_in sc_0344 "SELECT own_shelf_of FROM proposed_changes WHERE organization_id = 'org_0344'" "user_1" "0344 keeps the proposer's own shelf"
P344="INSERT INTO proposed_changes (organization_id, project_id, scope, kind, payload, proposed_by_kind, on_behalf_of, origin_conversation_id, own_shelf_of) VALUES ('org_0344'"
refused_in sc_0344 "$P344, NULL, 'organization', 'operation', '{}', 'agent', 'user_1', 'conv_0344', 'user_2')" "proposed_changes_own_shelf_of_proposer" "a record of another person's shelf was accepted"
refused_in sc_0344 "$P344, 'aaaaaaaa-0000-4000-8000-000000000344', 'project', 'operation', '{}', 'agent', 'user_1', 'conv_0344', 'user_1')" "proposed_changes_own_shelf_of_proposer" "a record in a project was accepted"
refused_in sc_0344 "$P344, NULL, 'organization', 'operation', '{}', 'agent', 'user_1', NULL, 'user_1')" "proposed_changes_own_shelf_of_proposer" "a record outside a chat was accepted"
apply_in sc_0344 0344_proposal_own_shelf.down.sql
check_in sc_0344 "SELECT count(*) FROM information_schema.columns WHERE table_name = 'proposed_changes' AND column_name = 'own_shelf_of'" "0" "0344 down drops the record"
check_in sc_0344 "SELECT count(*) FROM proposed_changes WHERE organization_id = 'org_0344'" "1" "0344 down keeps the proposal"
echo "==> 0344 own-shelf record of a proposal verified"
