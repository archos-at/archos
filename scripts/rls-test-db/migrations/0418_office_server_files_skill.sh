# shellcheck shell=bash
# Migration 0418: the skill office-server-files comes once and complete, leaves a skill an office owner wrote under that name, and its down takes only its own.
echo "==> verifying the 0418 skill and its down migration on sf_0418"
migrate_before sf_0418 0418_office_server_files_skill
SEEDED_0418="SELECT count(*) FROM platform_skills s JOIN platform_skill_files f ON f.skill_id = s.id AND f.path = 'SKILL.md' WHERE s.name = 'office-server-files' AND NOT s.published AND f.sha256 = encode(sha256(f.content), 'hex') AND f.size = octet_length(f.content) AND s.revision = encode(sha256(convert_to('SKILL.md:' || f.sha256, 'UTF8')), 'hex') AND strpos(convert_from(f.content, 'UTF8'), s.body) > 0"
AUDITED_0418="SELECT count(*) FROM platform_skill_audit WHERE skill_name = 'office-server-files'"
apply_in sf_0418 0418_office_server_files_skill.sql
apply_in sf_0418 0418_office_server_files_skill.sql   # up twice: idempotent
check_in sf_0418 "$SEEDED_0418" "1" "0418 seeds one skill, not yet published, whose file, body and revision agree"
check_in sf_0418 "$AUDITED_0418" "1" "0418 is audited once"
apply_in sf_0418 0418_office_server_files_skill.down.sql
check_in sf_0418 "SELECT (SELECT count(*) FROM platform_skills WHERE name = 'office-server-files') + ($AUDITED_0418)" "0" "0418 down takes the skill and its audit row away"
sql_in sf_0418 <<<"INSERT INTO platform_skills (name, description, body, created_by) VALUES ('office-server-files', 'd', 'ours', 'user_1');"
apply_in sf_0418 0418_office_server_files_skill.sql
apply_in sf_0418 0418_office_server_files_skill.down.sql
check_in sf_0418 "SELECT body || ':' || created_by FROM platform_skills WHERE name = 'office-server-files'" "ours:user_1" "0418 up and down leave a skill somebody wrote under that name"
