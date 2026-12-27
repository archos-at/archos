# shellcheck shell=bash
# Migration 0412: five skills name a folder, a number, a file type and a question that work as written;
# its down puts the sentences of the build before back.
echo "==> verifying the 0412 edit of five skills and its down migration on sf_0412"
migrate_before sf_0412 0412_skills_work_as_they_say
SAID_BEFORE_0412="SELECT count(*) FROM platform_skill_files f JOIN platform_skills s ON s.id = f.skill_id WHERE f.is_text AND f.path = 'SKILL.md' AND ((s.name IN ('detail-review', 'detail-returns') AND strpos(convert_from(f.content, 'UTF8'), '/workspace/out/') > 0) OR (s.name = 'model-stamps' AND strpos(convert_from(f.content, 'UTF8'), 'T-0\$') > 0) OR (s.name = 'making-files' AND strpos(convert_from(f.content, 'UTF8'), '.svg and .png. A file') > 0) OR (s.name = 'office-look' AND strpos(convert_from(f.content, 'UTF8'), 'One \`ask_user\` with one question') > 0))"
SAYS_NOW_0412="SELECT count(*) FROM platform_skills WHERE (name IN ('detail-review', 'detail-returns') AND strpos(body, '/workspace/<new name>.dxf') > 0) OR (name = 'model-stamps' AND strpos(body, 'padStart') > 0) OR (name = 'making-files' AND strpos(body, '.png and .dxf') > 0) OR (name = 'office-look' AND strpos(body, '\`ask-person\` through the door') > 0)"
STALE_0412="SELECT count(*) FROM platform_skills s WHERE s.name IN ('making-files', 'detail-review', 'detail-returns', 'model-stamps', 'office-look') AND s.revision <> (SELECT encode(sha256(convert_to(string_agg(path || ':' || sha256, E'\n' ORDER BY path COLLATE \"C\"), 'UTF8')), 'hex') FROM platform_skill_files WHERE skill_id = s.id)"
check_in sf_0412 "$SAID_BEFORE_0412" "5" "0412: the five files hold the old sentence before it"
apply_in sf_0412 0412_skills_work_as_they_say.sql
apply_in sf_0412 0412_skills_work_as_they_say.sql   # up twice: idempotent
check_in sf_0412 "$SAID_BEFORE_0412" "0" "0412: no file holds the old sentence"
check_in sf_0412 "$SAYS_NOW_0412" "5" "0412: the five bodies say the new sentence"
check_in sf_0412 "SELECT count(*) FROM platform_skill_files WHERE sha256 <> encode(sha256(content), 'hex') OR size <> octet_length(content)" "0" "0412: each file's sha256 and size describe its content"
check_in sf_0412 "$STALE_0412" "0" "0412 gives the edited skills their new revision"
apply_in sf_0412 0412_skills_work_as_they_say.down.sql
check_in sf_0412 "$SAID_BEFORE_0412" "5" "0412 down gives the build before its sentences back"
check_in sf_0412 "$SAYS_NOW_0412" "0" "0412 down: no body says the new sentence"
check_in sf_0412 "$STALE_0412" "0" "0412 down: the revision follows the content"
