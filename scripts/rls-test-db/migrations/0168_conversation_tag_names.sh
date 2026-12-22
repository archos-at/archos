# shellcheck shell=bash
# Migration 0168: English topic tags on conversations, and the DOWN.
#
# On a database of its own, migrated to whatever precedes 0168. Each array is
# rewritten element by element in the order of first appearance, an old key
# and its new spelling in one array collapse to one, a conversation without an
# old key is not touched (its `updated_at` stays), and the rewrite does not
# bump `updated_at` of one that is.
echo "==> verifying the 0168 conversation tag names and their down migration on grid_tag_names"
migrate_before grid_tag_names 0168_conversation_tag_names
sql_in grid_tag_names <<'SQL'
INSERT INTO conversations (id, organization_id, created_by, tags, updated_at) VALUES
  ('s_0168_a', 'org_0168', 'user_1', ARRAY['brandschutz', 'statik', 'brandschutz'], '2026-01-01 10:00:00+00'),
  ('s_0168_b', 'org_0168', 'user_1', ARRAY['allgemein'], '2026-01-02 10:00:00+00'),
  ('s_0168_c', 'org_0168', 'user_1', ARRAY['hygiene'], '2026-01-03 10:00:00+00'),
  ('s_0168_d', 'org_0168', 'user_1', ARRAY['fire_safety', 'brandschutz', 'energie'], '2026-01-04 10:00:00+00'),
  ('s_0168_e', 'org_0168', 'user_1', '{}', '2026-01-05 10:00:00+00');
SQL
apply_in grid_tag_names 0168_conversation_tag_names.sql
check_in grid_tag_names "SELECT string_agg(id || '=' || array_to_string(tags, '|'), ',' ORDER BY id) FROM conversations" "s_0168_a=fire_safety|structural,s_0168_b=general,s_0168_c=hygiene,s_0168_d=fire_safety|energy,s_0168_e=" "0168 rewrites the tags in order, without duplicates"
check_in grid_tag_names "SELECT count(*) FROM conversations WHERE updated_at <> ('2026-01-0' || (ascii(right(id, 1)) - 96)::text || ' 10:00:00+00')::timestamptz" "0" "0168 does not bump updated_at"
apply_in grid_tag_names 0168_conversation_tag_names.down.sql
check_in grid_tag_names "SELECT string_agg(id || '=' || array_to_string(tags, '|'), ',' ORDER BY id) FROM conversations" "s_0168_a=brandschutz|statik,s_0168_b=allgemein,s_0168_c=hygiene,s_0168_d=brandschutz|energie,s_0168_e=" "down restores the German keys"
apply_in grid_tag_names 0168_conversation_tag_names.sql
apply_in grid_tag_names 0168_conversation_tag_names.sql
check_in grid_tag_names "SELECT array_to_string(tags, '|') FROM conversations WHERE id = 's_0168_a'" "fire_safety|structural" "0168 re-applies, twice"
echo "==> 0168 conversation tag names and down migration verified"
