-- 0358: the office-look platform skill: an agent designs the office's or a project's
-- design system with the person in the conversation. It studies the office's own
-- files, drafts, looks at its draft as a real page and proposes it, round after
-- round. Delivery 'always', so every office has it without switching it on.
-- Generated through `bff/skills/folder.ts` as 0351 was; applying it again rewrites
-- the row.
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'office-look',
  $d$Someone wants a look, a design system, a corporate design or an appearance for the office or a project, or wants theirs changed? Design it with them in the conversation, from their own files, checked on real sample pages.$d$,
  $b$# Design the office's look

A design system decides how every file made for this office looks from now on. An
architect sees at once whether it is theirs. So work as a designer does: study what
they already have, draft, look at your own draft as a page, correct it, and only
then show it. The error to prevent is the generic look: default grey, a safe blue,
rules that would fit any office.

## Study first

1. **What is in use.** `design-system-get` `view: resolved` (with `projectId` for a
   project's look). `scope: platform` means the office has none of its own yet.
   `view: one` with its `id` shows the slots and files a change starts from.
2. **What the office already sends out.** Take the files the person attached or
   named. Without any, search yourself with `files-browse` and `document-list`: a
   letterhead, a report or slide template, a recent report or competition entry,
   on the office shelf first, then in projects. Two to four files are enough.
3. **Look at them.** `document-look` on the first page of each. An import reads
   values; only a look shows the character: where the logo stands, how much stays
   white, whether hierarchy comes from size, weight or colour, how lines are used.

When the person attached one file and asks for its look, that file is the source:
import it, and skip the search.

## Interview them

For a first look, put one `ask_user` to them after you studied and before you draft,
with two to four `questions`. A change of a few slots needs none. Ask what decides
the draft and what no file settles, with options from what you saw:

- **The direction**, when their files disagree or none sets it: two or three real
  directions, each a page in its `description` ("black on white, one large title, a
  thin red rule"), with its actual hex values in `colors`.
- **What it is for**, `multi_select`: reports, competition entries, slides, letters.
- **What must not change**, or what bothers them about how their files look today.
- **A file of their own**, `takes_file`, when the search found none that looks right:
  "Do you have a Word file that looks the way you want?" Import what they upload.

One round is enough, then draft. Without any usable file, design from their answers
and the direction they picked, and name what a letterhead would still settle. A
question the files already answer is not asked. Say in one sentence before the
call what you found. When nobody answers or they leave it to you, choose and say
what you chose.

## Draft

`design-system-get` `view: import` with up to four `documentId`s answers a `design`,
a `readme` and `sources`, which names the file each slot comes from. A slot whose
source is null is the platform's default and not the office's: decide it to go with
what you saw. Never pass a default off as something you found.

- **Colour.** Few. `accent` is the office's one signal colour; `ink`, `text`,
  `muted` and `band` carry the page. `lifted` lists colours that were too light to
  read and what they became: tell the person when one is a brand colour.
- **Files.** Each found file has a `documentId`, a `path` and often a `slot`. To use
  it, pass `{documentId, path}` in `fromDocuments` and write the `path` into that slot
  of `design` (`assets.logo`, `templates.docx`). A face goes into
  `type.heading.files` or `type.body.files` under its weight, with `family` and
  `weight` to match.
- **Fonts and licences.** Use a face only when its file is whole (`subset` is not
  true) and `embedding` is `installable` or `editable`; say in the `licence` what
  you know. Whether the office's licence allows embedding is the person's to
  confirm: leave `embed` false until they do. Without a usable file, take the closest
  face there is and name the one that is missing.
- **Rules.** The `readme` tells every later file how to use the slots. Rewrite it
  for this office: where the logo stands, what the accent marks, how a title looks,
  what this office never does. Each rule names its slot.

Start each draft from the one before it, with the same `from` and `fromDocuments`,
because nothing is stored until a draft is accepted.

## Look at your own draft

1. `design-system-get` `view: check` until it is `accepted`; each of its `problems`
   names the slot.
2. `view: draft-preview` with `format: pdf`, and with `format: pptx` when the office
   presents. Each answers a `stagedFileId`.
3. `document-look` with that `run_file`, beside what you saw of the office's own
   file. Would a colleague take the two for the same office? Check the title against
   the text, the logo's place and size, the accent on paper, the table, the margins.
4. Correct what is off and look again, three rounds at most.

When no sample can be made (503), go on with the checked draft and say that you
have not seen it on a page.

## Show it

Propose one `design-system-change`: `act: create` for a first look, `act: update`
with the `id` for a change. The person gets it as a card with a page, a slide and
everything that changes. Nothing is saved before they apply it. One draft at a time:
never several proposals for them to sort out.

Write beside it, in a few sentences: what you took from which file, what you decided
yourself and why, and the one thing that is theirs to settle, such as a font
licence.

## The next round

"Calmer", "the red is too loud", "more like our last report": turn the wish into
slots, change those and leave the rest exactly as it was. Then check, look and
propose the new draft; it takes the place of the earlier one. Say what you changed,
in their words. After a `create` was applied, later changes are `update`s of that
system.$b$,
  $m${"agents":"researcher","title":"Designing the office's look"}$m$::jsonb,
  true, 'always', 'cc5907143be3904388c9a578d0a29a3a39801d0c32248376c38179c48fb8e33e', 'migration'
)
ON CONFLICT ("name") DO UPDATE SET
  "description" = EXCLUDED."description",
  "body" = EXCLUDED."body",
  "metadata" = EXCLUDED."metadata",
  "published" = true,
  "delivery" = 'always',
  "revision" = EXCLUDED."revision",
  "updated_at" = now();
--> statement-breakpoint
DELETE FROM "platform_skill_files"
WHERE "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = 'office-look');
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "id", 'SKILL.md', convert_to($f$---
name: office-look
description: Someone wants a look, a design system, a corporate design or an appearance for the office or a project, or wants theirs changed? Design it with them in the conversation, from their own files, checked on real sample pages.
metadata:
  agents: researcher
  title: Designing the office's look
---
# Design the office's look

A design system decides how every file made for this office looks from now on. An
architect sees at once whether it is theirs. So work as a designer does: study what
they already have, draft, look at your own draft as a page, correct it, and only
then show it. The error to prevent is the generic look: default grey, a safe blue,
rules that would fit any office.

## Study first

1. **What is in use.** `design-system-get` `view: resolved` (with `projectId` for a
   project's look). `scope: platform` means the office has none of its own yet.
   `view: one` with its `id` shows the slots and files a change starts from.
2. **What the office already sends out.** Take the files the person attached or
   named. Without any, search yourself with `files-browse` and `document-list`: a
   letterhead, a report or slide template, a recent report or competition entry,
   on the office shelf first, then in projects. Two to four files are enough.
3. **Look at them.** `document-look` on the first page of each. An import reads
   values; only a look shows the character: where the logo stands, how much stays
   white, whether hierarchy comes from size, weight or colour, how lines are used.

When the person attached one file and asks for its look, that file is the source:
import it, and skip the search.

## Interview them

For a first look, put one `ask_user` to them after you studied and before you draft,
with two to four `questions`. A change of a few slots needs none. Ask what decides
the draft and what no file settles, with options from what you saw:

- **The direction**, when their files disagree or none sets it: two or three real
  directions, each a page in its `description` ("black on white, one large title, a
  thin red rule"), with its actual hex values in `colors`.
- **What it is for**, `multi_select`: reports, competition entries, slides, letters.
- **What must not change**, or what bothers them about how their files look today.
- **A file of their own**, `takes_file`, when the search found none that looks right:
  "Do you have a Word file that looks the way you want?" Import what they upload.

One round is enough, then draft. Without any usable file, design from their answers
and the direction they picked, and name what a letterhead would still settle. A
question the files already answer is not asked. Say in one sentence before the
call what you found. When nobody answers or they leave it to you, choose and say
what you chose.

## Draft

`design-system-get` `view: import` with up to four `documentId`s answers a `design`,
a `readme` and `sources`, which names the file each slot comes from. A slot whose
source is null is the platform's default and not the office's: decide it to go with
what you saw. Never pass a default off as something you found.

- **Colour.** Few. `accent` is the office's one signal colour; `ink`, `text`,
  `muted` and `band` carry the page. `lifted` lists colours that were too light to
  read and what they became: tell the person when one is a brand colour.
- **Files.** Each found file has a `documentId`, a `path` and often a `slot`. To use
  it, pass `{documentId, path}` in `fromDocuments` and write the `path` into that slot
  of `design` (`assets.logo`, `templates.docx`). A face goes into
  `type.heading.files` or `type.body.files` under its weight, with `family` and
  `weight` to match.
- **Fonts and licences.** Use a face only when its file is whole (`subset` is not
  true) and `embedding` is `installable` or `editable`; say in the `licence` what
  you know. Whether the office's licence allows embedding is the person's to
  confirm: leave `embed` false until they do. Without a usable file, take the closest
  face there is and name the one that is missing.
- **Rules.** The `readme` tells every later file how to use the slots. Rewrite it
  for this office: where the logo stands, what the accent marks, how a title looks,
  what this office never does. Each rule names its slot.

Start each draft from the one before it, with the same `from` and `fromDocuments`,
because nothing is stored until a draft is accepted.

## Look at your own draft

1. `design-system-get` `view: check` until it is `accepted`; each of its `problems`
   names the slot.
2. `view: draft-preview` with `format: pdf`, and with `format: pptx` when the office
   presents. Each answers a `stagedFileId`.
3. `document-look` with that `run_file`, beside what you saw of the office's own
   file. Would a colleague take the two for the same office? Check the title against
   the text, the logo's place and size, the accent on paper, the table, the margins.
4. Correct what is off and look again, three rounds at most.

When no sample can be made (503), go on with the checked draft and say that you
have not seen it on a page.

## Show it

Propose one `design-system-change`: `act: create` for a first look, `act: update`
with the `id` for a change. The person gets it as a card with a page, a slide and
everything that changes. Nothing is saved before they apply it. One draft at a time:
never several proposals for them to sort out.

Write beside it, in a few sentences: what you took from which file, what you decided
yourself and why, and the one thing that is theirs to settle, such as a font
licence.

## The next round

"Calmer", "the red is too loud", "more like our last report": turn the wish into
slots, change those and leave the rest exactly as it was. Then check, look and
propose the new draft; it takes the place of the earlier one. Say what you changed,
in their words. After a `create` was applied, later changes are `update`s of that
system.
$f$, 'UTF8'), 5969, '43bf5ab5c5dde7f2a649eabd43090c140321e3766e7f0e4011946e6058232058', true
FROM "platform_skills"
WHERE "name" = 'office-look';
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", 'always', true, 'migration'
FROM "platform_skills"
WHERE "name" = 'office-look'
  AND NOT EXISTS (
    SELECT 1 FROM "platform_skill_audit"
    WHERE "platform_skill_audit"."skill_id" = "platform_skills"."id"
      AND "platform_skill_audit"."action" = 'import'
      AND "platform_skill_audit"."actor" = 'migration'
      AND "platform_skill_audit"."revision" = "platform_skills"."revision"
  );
