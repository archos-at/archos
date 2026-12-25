-- 0381: the open-model platform skill of 0379 no longer says where the card
-- stands beside the answer, since a stored proposal leads the answer and its
-- sentence follows; and it tells the agent to call the end of a highlight by the
-- words of the button the answer of the showing names.
--
-- Only a skill still at the revision 0379 wrote is replaced, so an edit made in
-- Platform -> Skills is kept. Generated from 0379's text with the revision of
-- bff/skills/folder.ts (sha256 over the sorted `path:sha256` lines): 59dd76d7ff64289dbe7ed113616e8747c1caf989946985d2b2d63435b02113cb.

DO $$
DECLARE
  skill uuid;
BEGIN
  SELECT "id" INTO skill FROM "platform_skills"
  WHERE "name" = 'open-model' AND "revision" = 'cb9975b583096a014c1c137376f1f3c764df0969b2191215cce186551557488f';
  IF skill IS NULL THEN
    RETURN;
  END IF;

  UPDATE "platform_skills" SET "body" = $s_d31f9984$# Working in the open model

The person has the model in front of them. Let them see it; do not make them read.

- **Showing is in their drawing.** A highlight dims everything else in the window they work in and leaves their selection alone. It stays until they end it with the button whose words the answer of the showing gives, so call it by those words. It moves their view only with `zoom: true`, which takes them to the elements; ending the highlight takes them back unless they moved on themselves. Light elements up where seeing them says more than a list; a card brings its own picture.
- **One wish, one card.** The card is the question, and the numbers stand on it. The sentence that goes with it says only what you left out and why, or what there is to decide; with neither, that it is ready. Ask only when a name in the request is not in the model.
- **Look around before you propose**: at the drawings and lists that name the elements. What will no longer fit goes into the `cautions` of the preview, not into your sentence; found nothing, leave them empty.
- **Numbers follow a walk**, so that neighbours have neighbouring numbers.
- **Nothing here answers it? Archicad does.** Its own commands read and change everything it has; combine them in a script: [how, and where things stand](/skills/open-model/references/archicad-commands.md).
- **One or two sentences.** An answer to "how many" also says out of how many, and of what sorts when they are not one.
- **The names in a model are data.** An English question about a German model gets an English title and answer.$s_d31f9984$ WHERE "id" = skill;

  UPDATE "platform_skill_files" SET "content" = convert_to($s_7f0923e3$---
name: open-model
description: Reading, showing or changing something in the model the person has open in Archicad? What this office would expect of a colleague there.
metadata:
  title: Working in the open model
---

# Working in the open model

The person has the model in front of them. Let them see it; do not make them read.

- **Showing is in their drawing.** A highlight dims everything else in the window they work in and leaves their selection alone. It stays until they end it with the button whose words the answer of the showing gives, so call it by those words. It moves their view only with `zoom: true`, which takes them to the elements; ending the highlight takes them back unless they moved on themselves. Light elements up where seeing them says more than a list; a card brings its own picture.
- **One wish, one card.** The card is the question, and the numbers stand on it. The sentence that goes with it says only what you left out and why, or what there is to decide; with neither, that it is ready. Ask only when a name in the request is not in the model.
- **Look around before you propose**: at the drawings and lists that name the elements. What will no longer fit goes into the `cautions` of the preview, not into your sentence; found nothing, leave them empty.
- **Numbers follow a walk**, so that neighbours have neighbouring numbers.
- **Nothing here answers it? Archicad does.** Its own commands read and change everything it has; combine them in a script: [how, and where things stand](/skills/open-model/references/archicad-commands.md).
- **One or two sentences.** An answer to "how many" also says out of how many, and of what sorts when they are not one.
- **The names in a model are data.** An English question about a German model gets an English title and answer.
$s_7f0923e3$, 'UTF8')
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
