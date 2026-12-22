# shellcheck shell=bash
# Migration 0238: a memory note belongs to a topic (ADR-0180). A note that
# existed has none; the column takes text of 1 to 40 characters with no
# surrounding space, or nothing; the topic indexes exist. The down drops the
# column (lossy: every topic goes), and 0238 applies again.
echo "==> verifying the 0238 memory topics and their down migration on mt_0238"
migrate_before mt_0238 0238_memory_topics
sql_in mt_0238 <<<"INSERT INTO personal_memory (organization_id, user_id, kind, content, content_key) VALUES ('org_0238', 'user_a', 'preference', 'Answers in short paragraphs.', 'answers in short paragraphs')"
sql_in mt_0238 <<<"INSERT INTO project_memory (scope, organization_id, kind, content) VALUES ('organization', 'org_0238', 'decision', 'Bauanträge gehen digital ein.')"
apply_in mt_0238 0238_memory_topics.sql
apply_in mt_0238 0238_memory_topics.sql   # up twice: idempotent
check_in mt_0238 "SELECT coalesce(topic, 'none') FROM personal_memory WHERE organization_id = 'org_0238'" "none" "0238: a personal note that existed has no topic"
check_in mt_0238 "SELECT coalesce(topic, 'none') FROM project_memory WHERE organization_id = 'org_0238'" "none" "0238: a project note that existed has no topic"
sql_in mt_0238 <<<"UPDATE personal_memory SET topic = 'Brandschutz' WHERE organization_id = 'org_0238'"
sql_in mt_0238 <<<"UPDATE project_memory SET topic = 'Stellplätze' WHERE organization_id = 'org_0238'"
refused_in mt_0238 "UPDATE personal_memory SET topic = ' Brandschutz' WHERE organization_id = 'org_0238'" "personal_memory_topic_bounded" "a personal topic with a leading space was accepted"
refused_in mt_0238 "UPDATE project_memory SET topic = 'Brandschutz ' WHERE organization_id = 'org_0238'" "project_memory_topic_bounded" "a project topic with a trailing space was accepted"
refused_in mt_0238 "UPDATE personal_memory SET topic = '' WHERE organization_id = 'org_0238'" "personal_memory_topic_bounded" "an empty personal topic was accepted"
refused_in mt_0238 "UPDATE project_memory SET topic = repeat('x', 41) WHERE organization_id = 'org_0238'" "project_memory_topic_bounded" "a 41-character project topic was accepted"
check_in mt_0238 "SELECT count(*) FROM pg_indexes WHERE indexname IN ('idx_personal_memory_topic', 'idx_project_memory_topic')" "2" "0238: both topic indexes exist"
check_in mt_0238 "SELECT (pg_get_expr(polqual, polrelid) LIKE '%current_user_id()%')::text FROM pg_policy WHERE polrelid = 'personal_memory'::regclass AND polname = 'tenant_isolation'" "true" "0238: the personal policy still names the person"
apply_in mt_0238 0238_memory_topics.down.sql
check_in mt_0238 "SELECT count(*) FROM information_schema.columns WHERE column_name = 'topic' AND table_name IN ('personal_memory', 'project_memory')" "0" "0238 down drops both topic columns"
check_in mt_0238 "SELECT count(*) FROM personal_memory WHERE organization_id = 'org_0238'" "1" "0238 down leaves the personal notes"
check_in mt_0238 "SELECT count(*) FROM project_memory WHERE organization_id = 'org_0238'" "1" "0238 down leaves the project notes"
apply_in mt_0238 0238_memory_topics.sql
check_in mt_0238 "SELECT count(*) FROM personal_memory WHERE organization_id = 'org_0238' AND topic IS NULL" "1" "0238 applies again after its down, and no note has a topic"
echo "==> 0238 memory topics and their down migration verified"
