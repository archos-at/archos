# shellcheck shell=bash
# 0221: an edition's scope (ADR-0178) is a JSON object or absent; the down
# drops the column, and 0221 applies again.
echo "==> verifying 0221 edition scope and its down migration on aw_0221"
migrate_until aw_0221 0221_edition_applies_when
check_in aw_0221 "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'knowledge_edition_revisions_applies_when_object'" "CHECK (((applies_when IS NULL) OR (jsonb_typeof(applies_when) = 'object'::text)))" "0221: a scope is a JSON object or absent"
apply_in aw_0221 0221_edition_applies_when.down.sql
check_in aw_0221 "SELECT count(*) FROM information_schema.columns WHERE table_name = 'knowledge_edition_revisions' AND column_name = 'applies_when'" "0" "0221 down drops the column"
apply_in aw_0221 0221_edition_applies_when.sql
check_in aw_0221 "SELECT count(*) FROM information_schema.columns WHERE table_name = 'knowledge_edition_revisions' AND column_name = 'applies_when'" "1" "0221 applies again after its down"
echo "==> 0221 edition scope and its down migration verified"
