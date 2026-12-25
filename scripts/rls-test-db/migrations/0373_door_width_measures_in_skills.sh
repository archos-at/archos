# shellcheck shell=bash
# Migration 0373: the model-measuring skill names the two door width measures, and
# its down puts the one of the build before back.
echo "==> verifying the 0373 door width skill edit and its down migration on sf_0373"
migrate_before sf_0373 0373_door_width_measures_in_skills
RETIRED_0373="SELECT count(*) FROM platform_skill_files WHERE is_text AND strpos(convert_from(content, 'UTF8'), 'clearWidth') > 0"
STALE_0373="SELECT count(*) FROM platform_skills s WHERE s.name = 'ifc-spatial-reasoning' AND s.revision <> (SELECT encode(sha256(convert_to(string_agg(path || ':' || sha256, E'\n' ORDER BY path COLLATE \"C\"), 'UTF8')), 'hex') FROM platform_skill_files WHERE skill_id = s.id)"
check_in sf_0373 "$RETIRED_0373" "3" "0373: three files name the retired measure before it"
apply_in sf_0373 0373_door_width_measures_in_skills.sql
apply_in sf_0373 0373_door_width_measures_in_skills.sql   # up twice: idempotent
check_in sf_0373 "$RETIRED_0373" "0" "0373: no skill file names the retired measure"
check_in sf_0373 "SELECT count(*) FROM platform_skills WHERE strpos(body, 'clearWidth') > 0" "0" "0373: no skill body names the retired measure"
check_in sf_0373 "SELECT count(*) FROM platform_skill_files WHERE is_text AND strpos(convert_from(content, 'UTF8'), 'passageWidth') > 0" "3" "0373 names the passage width where the retired measure stood"
check_in sf_0373 "SELECT count(*) FROM platform_skill_files WHERE sha256 <> encode(sha256(content), 'hex') OR size <> octet_length(content)" "0" "0373: each file's sha256 and size describe its content"
check_in sf_0373 "$STALE_0373" "0" "0373 gives the edited skill its new revision"
apply_in sf_0373 0373_door_width_measures_in_skills.down.sql
check_in sf_0373 "$RETIRED_0373" "3" "0373 down gives the build before its measure back"
check_in sf_0373 "$STALE_0373" "0" "0373 down: the revision follows the content"
