#!/usr/bin/env bash
# drop after release 2027-W12: 0374. The copy into issues, tried on a throwaway copy of a database: what every
# annotation and reply says, who reads it and what hangs on it, before and after, and once more after the down
# migration. Prints counts, never a text.
#
#   TRIAL_SOURCE_URL  the database to copy, as a role that reads every row; pg_dump only reads it
#
# The copy is in a server of its own, in a temporary directory, that nothing but this script reaches and that goes when
# it ends, also when it fails. Needs the server programs of the source's version, and not to be root: an official
# postgres image, as its user postgres.
set -euo pipefail

: "${TRIAL_SOURCE_URL:?the database to copy}"
runtime=${TRIAL_RUNTIME_ROLE:-app_rw}
here=$(cd "$(dirname "$0")" && pwd)
migration=$here/../../migrations/0374_annotations_are_issues
own=$(mktemp -d)
trap 'pg_ctl -D "$own/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$own"; echo "copy deleted"' EXIT

initdb -D "$own/data" -U postgres --auth=trust --encoding=UTF8 --locale=C >/dev/null
pg_ctl -D "$own/data" -o "-k $own -c listen_addresses='' -c fsync=off" -l "$own/log" -w start >/dev/null
trial() {
  PGOPTIONS='-c client_min_messages=warning' psql -h "$own" -U postgres -d postgres -X -q -A -t -F '|' -v ON_ERROR_STOP=1 -v "runtime=$runtime" "$@"
}

psql "$TRIAL_SOURCE_URL" -X -q -A -t -v ON_ERROR_STOP=1 -c "
  SELECT format('CREATE ROLE %I NOLOGIN %s;', rolname, CASE WHEN rolbypassrls OR rolsuper THEN 'BYPASSRLS' ELSE 'NOBYPASSRLS' END)
    FROM pg_roles WHERE rolname !~ '^pg_' AND rolname <> 'postgres'
  UNION ALL
  SELECT format('GRANT %I TO %I;', r.rolname, m.rolname)
    FROM pg_auth_members a JOIN pg_roles r ON r.oid = a.roleid JOIN pg_roles m ON m.oid = a.member
   WHERE r.rolname !~ '^pg_' AND r.rolname <> 'postgres' AND m.rolname <> 'postgres'
   ORDER BY 1" | trial -f -
pg_dump --no-publications --no-subscriptions "$TRIAL_SOURCE_URL" | trial -f - >/dev/null
echo "copied"

trial -f - <<'SQL'
CREATE SCHEMA trial;
CREATE TABLE trial.people (org text, person text, guest boolean, PRIMARY KEY (org, person, guest));
CREATE TABLE trial.seen (phase text, org text, person text, guest boolean, store text, id uuid, said text);
CREATE TABLE trial.stored (phase text, store text, rows bigint, said text);
GRANT USAGE ON SCHEMA trial TO :"runtime";
GRANT INSERT ON trial.seen TO :"runtime";

-- Per office: up to five who keep annotated files of their own, one who keeps none, and every guest.
INSERT INTO trial.people
  SELECT org, owner, false FROM (
    SELECT DISTINCT d.organization_id AS org, d.owner_user_id AS owner,
           dense_rank() OVER (PARTITION BY d.organization_id ORDER BY d.owner_user_id) AS n
      FROM documents d JOIN document_annotations a ON a.document_id = d.id WHERE d.owner_user_id IS NOT NULL) owners
   WHERE n <= 5
  UNION SELECT DISTINCT organization_id, 'nobody in particular', false FROM document_annotations
  UNION SELECT DISTINCT organization_id, unnest(shared_with), true FROM document_annotations;

CREATE FUNCTION trial.look(phase text, items regclass, replies regclass, runtime name) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  who trial.people;
  held record;
BEGIN
  FOR who IN SELECT * FROM trial.people LOOP
    PERFORM set_config('app.organization_id', who.org, true), set_config('app.user_id', who.person, true);
    EXECUTE format('SET LOCAL ROLE %I', runtime);
    EXECUTE format($q$
      INSERT INTO trial.seen
        SELECT $1, $2, $3, $4, 'annotations', a.id, md5((to_jsonb(a) - 'issue_id' - 'carried_on')::text)
          FROM %1$s a WHERE NOT $4 OR $3 = ANY (a.shared_with)
        UNION ALL
        SELECT $1, $2, $3, $4, 'replies', r.id,
               md5((to_jsonb(r) || jsonb_build_object('author_kind', r.author_kind = 'person'))::text)
          FROM %2$s r JOIN %1$s a ON a.id = r.annotation_id WHERE NOT $4 OR $3 = ANY (a.shared_with)$q$, items, replies)
      USING phase, who.org, who.person, who.guest;
    RESET ROLE;
  END LOOP;

  EXECUTE format($q$
    INSERT INTO trial.stored
      SELECT $1, 'annotations', count(*), md5(string_agg(md5((to_jsonb(a) - 'issue_id' - 'carried_on')::text), '' ORDER BY a.id)) FROM %s a
      UNION ALL
      SELECT $1, 'replies', count(*), md5(string_agg(md5((to_jsonb(r) || jsonb_build_object('author_kind', r.author_kind = 'person'))::text), '' ORDER BY r.id)) FROM %s r
      UNION ALL
      SELECT $1, 'issues of projects', count(*), md5(string_agg(concat_ws('|', i.id, i.number, i.status, i.body, i.assignee_user_id, i.due_on), '' ORDER BY i.id))
        FROM project_issues i WHERE i.project_id IS NOT NULL$q$, items, replies) USING phase;
  FOR held IN
    SELECT DISTINCT c.conrelid::regclass AS store, a.attname AS key
      FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
     WHERE c.contype = 'f' AND c.confrelid = 'document_annotations'::regclass
       AND c.conrelid NOT IN ('document_annotations'::regclass, 'document_annotation_replies'::regclass, 'project_issue_replies'::regclass)
  LOOP
    EXECUTE format('INSERT INTO trial.stored SELECT $1, $2, count(*), md5(string_agg(%1$I::text, '''' ORDER BY %1$I::text)) FROM %2$s', held.key, held.store)
      USING phase, held.store::text || '.' || held.key;
  END LOOP;
END $$;

-- What a person reads of the issues themselves, without the views: a thread of a place they do not read, or an issue
-- at home on a file they do not read.
CREATE FUNCTION trial.look_past_the_views(runtime name) RETURNS void LANGUAGE plpgsql AS $$
DECLARE who trial.people;
BEGIN
  FOR who IN SELECT * FROM trial.people WHERE NOT guest LOOP
    PERFORM set_config('app.organization_id', who.org, true), set_config('app.user_id', who.person, true);
    EXECUTE format('SET LOCAL ROLE %I', runtime);
    INSERT INTO trial.seen
      SELECT 'issues', who.org, who.person, false, 'replies', r.id, '' FROM project_issue_replies r WHERE r.annotation_id IS NOT NULL
      UNION ALL
      SELECT 'issues', who.org, who.person, false, 'annotations', a.id, ''
        FROM project_issues i JOIN document_annotations a ON a.issue_id = i.id AND NOT a.carried_on WHERE i.home_document_id IS NOT NULL
      UNION ALL
      SELECT 'issues', who.org, who.person, false, 'annotations', i.id, ''
        FROM project_issues i WHERE i.home_document_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM document_annotations a WHERE a.issue_id = i.id);
    RESET ROLE;
  END LOOP;
END $$;

CREATE VIEW trial.differences AS
  WITH phases (phase) AS (SELECT DISTINCT phase FROM trial.stored WHERE phase <> 'before'),
  before AS (SELECT p.phase, s.org, s.person, s.guest, s.store, s.id, s.said FROM trial.seen s CROSS JOIN phases p WHERE s.phase = 'before'),
  later AS (SELECT phase, org, person, guest, store, id, said FROM trial.seen WHERE phase IN (SELECT phase FROM phases))
  SELECT phase, store || ' a ' || CASE WHEN guest THEN 'guest' ELSE 'person' END || ' no longer reads as before' AS what, count(*) AS rows
    FROM (SELECT * FROM before EXCEPT SELECT * FROM later) lost GROUP BY 1, 2
  UNION ALL
  SELECT phase, store || ' a ' || CASE WHEN guest THEN 'guest' ELSE 'person' END || ' did not read like this before', count(*)
    FROM (SELECT * FROM later EXCEPT SELECT * FROM before) gained GROUP BY 1, 2
  UNION ALL
  SELECT 'issues', store || ' of an issue a person reads without reading its place', count(*)
    FROM (SELECT org, person, store, id FROM trial.seen WHERE phase = 'issues'
          EXCEPT SELECT org, person, store, id FROM trial.seen WHERE phase = 'before') leaked GROUP BY 1, 2
  UNION ALL
  SELECT p.phase, b.store || ' as stored', 1
    FROM phases p CROSS JOIN trial.stored b LEFT JOIN trial.stored s ON s.phase = p.phase AND s.store = b.store
   WHERE b.phase = 'before' AND (s.rows, s.said) IS DISTINCT FROM (b.rows, b.said);
SQL

sql() { trial -f - <<<"$1"; }
left() { trial -f "$here/dry-run.sql" | awk -F '|' '{ rows += $2 } END { print rows + 0 }'; }
on_tables="'document_annotations', 'document_annotation_replies', :'runtime'"
on_views="'annotation_items', 'annotation_item_replies', :'runtime'"

sql "SELECT trial.look('before', $on_tables);" >/dev/null
trial -f "$migration.sql" >/dev/null
sql "SELECT trial.look('migrated', $on_views);" >/dev/null
echo "to copy: $(left)"
trial -f "$here/count.sql"
SECONDS=0
trial -f "$here/apply.sql" >/dev/null
echo "copy took ${SECONDS} s, left: $(left)"
sql "SELECT trial.look('copied', $on_views); SELECT trial.look_past_the_views(:'runtime');" >/dev/null
written=$(sql "SELECT count(*) FROM project_issues; SELECT count(*) FROM project_issue_replies;")
trial -f "$here/apply.sql" >/dev/null
[ "$written" = "$(sql "SELECT count(*) FROM project_issues; SELECT count(*) FROM project_issue_replies;")" ] || { echo "FAIL: a second copy wrote again"; exit 1; }
remaining=$(left)
trial -f "$migration.down.sql" >/dev/null
sql "SELECT trial.look('taken back', $on_tables);" >/dev/null

sql "SELECT 'offices', count(DISTINCT org) FROM trial.people UNION ALL SELECT 'people', count(*) FROM trial.people WHERE NOT guest
     UNION ALL SELECT 'guests', count(*) FROM trial.people WHERE guest UNION ALL SELECT store, rows FROM trial.stored WHERE phase = 'before';"
differences=$(sql "SELECT * FROM trial.differences ORDER BY 1, 2;")
if [ "$remaining" != 0 ] || [ -n "$differences" ]; then
  printf 'FAIL: %s rows left to copy\n%s\n' "$remaining" "$differences"
  exit 1
fi
echo "PASS: 0 differences"
