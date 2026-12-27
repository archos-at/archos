# shellcheck shell=bash
# Migration 0413: the model skill carries no figures of a test model, the drawing skill is described by its
# open marks and speaks formally, the sketch skill names no trace; its down puts the build before back.
echo "==> verifying the 0413 edit of three skills and its down migration on sf_0413"
migrate_before sf_0413 0413_skills_after_the_audit
SAID_BEFORE_0413="SELECT count(*) FROM platform_skill_files f JOIN platform_skills s ON s.id = f.skill_id WHERE f.is_text AND ((s.name = 'ifc-spatial-reasoning' AND f.path = 'SKILL.md' AND strpos(convert_from(f.content, 'UTF8'), '2.70 m') > 0 AND strpos(convert_from(f.content, 'UTF8'), '1.847 m') > 0) OR (s.name = 'reading-drawings' AND f.path = 'SKILL.md' AND strpos(convert_from(f.content, 'UTF8'), 'description: A new index, a count') > 0) OR (s.name = 'reading-drawings' AND f.path = 'references/worked-examples.md' AND strpos(convert_from(f.content, 'UTF8'), 'wenn du willst') > 0 AND strpos(convert_from(f.content, 'UTF8'), 'die du') > 0 AND strpos(convert_from(f.content, 'UTF8'), 'Soll ich') > 0) OR (s.name = 'excalidraw-sketch' AND f.path = 'SKILL.md' AND strpos(convert_from(f.content, 'UTF8'), 'on the trace') > 0))"
SAYS_NOW_0413="SELECT count(*) FROM platform_skills WHERE (name = 'ifc-spatial-reasoning' AND strpos(body, 'means every room up there') > 0 AND strpos(body, '2.70 m') = 0) OR (name = 'reading-drawings' AND strpos(description, 'which open marks') > 0) OR (name = 'excalidraw-sketch' AND strpos(body, 'claims a') > 0)"
STALE_0413="SELECT count(*) FROM platform_skills s WHERE s.name IN ('ifc-spatial-reasoning', 'reading-drawings', 'excalidraw-sketch') AND s.revision <> (SELECT encode(sha256(convert_to(string_agg(path || ':' || sha256, E'\n' ORDER BY path COLLATE \"C\"), 'UTF8')), 'hex') FROM platform_skill_files WHERE skill_id = s.id)"
check_in sf_0413 "$SAID_BEFORE_0413" "4" "0413: the four files hold the old text before it"
apply_in sf_0413 0413_skills_after_the_audit.sql
apply_in sf_0413 0413_skills_after_the_audit.sql   # up twice: idempotent
check_in sf_0413 "$SAID_BEFORE_0413" "0" "0413: no file holds the old text"
check_in sf_0413 "$SAYS_NOW_0413" "3" "0413: the three skills say the new text"
check_in sf_0413 "SELECT count(*) FROM platform_skill_files WHERE sha256 <> encode(sha256(content), 'hex') OR size <> octet_length(content)" "0" "0413: each file's sha256 and size describe its content"
check_in sf_0413 "$STALE_0413" "0" "0413 gives the edited skills their new revision"
apply_in sf_0413 0413_skills_after_the_audit.down.sql
check_in sf_0413 "$SAID_BEFORE_0413" "4" "0413 down gives the build before its text back"
check_in sf_0413 "$SAYS_NOW_0413" "0" "0413 down: no skill says the new text"
check_in sf_0413 "$STALE_0413" "0" "0413 down: the revision follows the content"
