# shellcheck shell=bash
# Migration 0375: code-mode names the operation that states an answer's fields and making-files says which skill
# a run holds; its down puts the two sentences of the build before back.
echo "==> verifying the 0375 edit of two skills and its down migration on sf_0375"
migrate_before sf_0375 0375_skills_say_what_the_door_does
SAID_BEFORE_0375="SELECT count(*) FROM platform_skill_files f JOIN platform_skills s ON s.id = f.skill_id WHERE f.is_text AND f.path = 'SKILL.md' AND ((s.name = 'code-mode' AND strpos(convert_from(f.content, 'UTF8'), 'first, then write the job.') > 0) OR (s.name = 'making-files' AND strpos(convert_from(f.content, 'UTF8'), '- A skill you read this turn is in the run') > 0))"
SAYS_NOW_0375="SELECT count(*) FROM platform_skills WHERE (name = 'code-mode' AND strpos(body, '\`describe-operation\` shows the fields where it can') > 0) OR (name = 'making-files' AND strpos(body, 'one the source names by that') > 0)"
STALE_0375="SELECT count(*) FROM platform_skills s WHERE s.name IN ('code-mode', 'making-files') AND s.revision <> (SELECT encode(sha256(convert_to(string_agg(path || ':' || sha256, E'\n' ORDER BY path COLLATE \"C\"), 'UTF8')), 'hex') FROM platform_skill_files WHERE skill_id = s.id)"
check_in sf_0375 "$SAID_BEFORE_0375" "2" "0375: both files hold the old sentence before it"
apply_in sf_0375 0375_skills_say_what_the_door_does.sql
apply_in sf_0375 0375_skills_say_what_the_door_does.sql   # up twice: idempotent
check_in sf_0375 "$SAID_BEFORE_0375" "0" "0375: no file holds the old sentence"
check_in sf_0375 "$SAYS_NOW_0375" "2" "0375: both bodies say the new sentence"
check_in sf_0375 "SELECT count(*) FROM platform_skill_files WHERE sha256 <> encode(sha256(content), 'hex') OR size <> octet_length(content)" "0" "0375: each file's sha256 and size describe its content"
check_in sf_0375 "$STALE_0375" "0" "0375 gives the edited skills their new revision"
apply_in sf_0375 0375_skills_say_what_the_door_does.down.sql
check_in sf_0375 "$SAID_BEFORE_0375" "2" "0375 down gives the build before its sentences back"
check_in sf_0375 "$SAYS_NOW_0375" "0" "0375 down: no body says the new sentence"
check_in sf_0375 "$STALE_0375" "0" "0375 down: the revision follows the content"
