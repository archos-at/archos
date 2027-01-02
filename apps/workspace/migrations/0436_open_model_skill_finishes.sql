-- The open-model skill sent typed labels and dimensions that no longer fit a change into the card's cautions,
-- so the person was told of them and had to correct them by hand. They now change on the same card.
-- Only a skill as 0393 left it is edited, one a person changed is left whole.

DO $$
DECLARE
  skill uuid;
BEGIN
  SELECT "id" INTO skill FROM "platform_skills"
  WHERE "name" = 'open-model' AND "revision" = '1014791ce6667e487cb1f6774467493fb363158527060df7732a435bdeb9807d';
  IF skill IS NULL THEN
    RETURN;
  END IF;

  UPDATE "platform_skills" SET "body" = replace("body", $old$- **Look around before you propose**: at the drawings and lists that name the elements. What will no longer fit goes into the `cautions` of the preview, not into your sentence; found nothing, leave them empty.$old$, $new$- **Done means the drawings are true again.** Typed text and dimensions that still tell the old state change on the same card; `cautions` are for what only a person can settle.$new$) WHERE "id" = skill;

  UPDATE "platform_skill_files"
  SET "content" = convert_to(replace(convert_from("content", 'UTF8'), $old$- **Look around before you propose**: at the drawings and lists that name the elements. What will no longer fit goes into the `cautions` of the preview, not into your sentence; found nothing, leave them empty.$old$, $new$- **Done means the drawings are true again.** Typed text and dimensions that still tell the old state change on the same card; `cautions` are for what only a person can settle.$new$), 'UTF8')
  WHERE "skill_id" = skill AND "path" = 'SKILL.md';

  UPDATE "platform_skill_files"
  SET
    "size" = octet_length("content"),
    "sha256" = encode(sha256("content"), 'hex')
  WHERE "is_text" AND "skill_id" = skill;

  UPDATE "platform_skills"
  SET "revision" = (
    SELECT encode(sha256(convert_to(string_agg("path" || ':' || "sha256", E'\n' ORDER BY "path" COLLATE "C"), 'UTF8')), 'hex')
    FROM "platform_skill_files"
    WHERE "skill_id" = skill
  )
  WHERE "id" = skill;

  INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
  SELECT "id", "name", 'files', "revision", "delivery", "published", 'migration'
  FROM "platform_skills"
  WHERE "id" = skill;
END
$$;
