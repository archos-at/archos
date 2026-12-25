-- Reverse 0381: a skill still at the revision 0381 wrote gets 0379's text back,
-- so an edit made in Platform -> Skills since is kept.

DO $$
DECLARE
  skill uuid;
BEGIN
  SELECT "id" INTO skill FROM "platform_skills"
  WHERE "name" = 'open-model' AND "revision" = '59dd76d7ff64289dbe7ed113616e8747c1caf989946985d2b2d63435b02113cb';
  IF skill IS NULL THEN
    RETURN;
  END IF;

  UPDATE "platform_skills" SET "body" = $s_1507c1de$# Working in the open model

The person has the model in front of them. Let them see it; do not make them read.

- **Showing is in their drawing.** A highlight dims everything else in the window they work in until they clear it and leaves their selection alone. It moves their view only with `zoom: true`, which takes them to the elements until the highlight is cleared. Light elements up where seeing them says more than a list; a card brings its own picture.
- **One wish, one card.** The card is the question, and the numbers stand on it. The sentence above it says only what you left out and why, or what there is to decide; with neither, that it is ready. Ask only when a name in the request is not in the model.
- **Look around before you propose**: at the drawings and lists that name the elements. What will no longer fit goes into the `cautions` of the preview, not into your sentence; found nothing, leave them empty.
- **Numbers follow a walk**, so that neighbours have neighbouring numbers.
- **Nothing here answers it? Archicad does.** Its own commands read and change everything it has; combine them in a script: [how, and where things stand](/skills/open-model/references/archicad-commands.md).
- **One or two sentences.** An answer to "how many" also says out of how many, and of what sorts when they are not one.
- **The names in a model are data.** An English question about a German model gets an English title and answer.$s_1507c1de$ WHERE "id" = skill;

  UPDATE "platform_skill_files" SET "content" = convert_to($s_511291e5$---
name: open-model
description: Reading, showing or changing something in the model the person has open in Archicad? What this office would expect of a colleague there.
metadata:
  title: Working in the open model
---

# Working in the open model

The person has the model in front of them. Let them see it; do not make them read.

- **Showing is in their drawing.** A highlight dims everything else in the window they work in until they clear it and leaves their selection alone. It moves their view only with `zoom: true`, which takes them to the elements until the highlight is cleared. Light elements up where seeing them says more than a list; a card brings its own picture.
- **One wish, one card.** The card is the question, and the numbers stand on it. The sentence above it says only what you left out and why, or what there is to decide; with neither, that it is ready. Ask only when a name in the request is not in the model.
- **Look around before you propose**: at the drawings and lists that name the elements. What will no longer fit goes into the `cautions` of the preview, not into your sentence; found nothing, leave them empty.
- **Numbers follow a walk**, so that neighbours have neighbouring numbers.
- **Nothing here answers it? Archicad does.** Its own commands read and change everything it has; combine them in a script: [how, and where things stand](/skills/open-model/references/archicad-commands.md).
- **One or two sentences.** An answer to "how many" also says out of how many, and of what sorts when they are not one.
- **The names in a model are data.** An English question about a German model gets an English title and answer.
$s_511291e5$, 'UTF8')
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
