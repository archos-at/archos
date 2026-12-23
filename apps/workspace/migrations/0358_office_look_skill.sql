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

## Start from a file of theirs

A person shows you their look faster than they can describe it. So the file comes first,
before any search and before any question about taste.

- **They attached one.** That is the source. Ask nothing and search nothing: look at
  it, import it, draft. If it cannot be opened or holds nothing to take over, say so at
  once in one sentence and ask for another.
- **They attached none.** One `ask_user` with one question, before you search: "Do you
  have a file that looks the way you want?", in their language, with `takes_file` and
  one option, "Start without one".
- **They start without one.** Look for yourself with `files-browse` and
  `document-list`: a letterhead, a template, a recent report, on the office shelf
  first. Found something good: use it and say which file it was. Found nothing: one
  last `ask_user`, "Which one feels like you?", with three directions
  an office like theirs would really choose. Each option: a `label` of two or three
  words, `colors` with paper, ink and accent in this order, and `face`. Make the three
  far apart, in typeface, paper and accent, and give each its own `language` when you
  draft it. The same call may carry one second question they can skip: "Is there
  something your office always does, or never does?" The answer goes into the words.

Never ask what the look is for, what must not change, or for the values of a slot. A
change to a look they have ("calmer", "our new blue") needs no question at all.

Say no plan and write no list of steps: one short sentence on what you are looking at
is enough until the draft stands.

`design-system-get` `view: resolved` (with `projectId` for a project's look) says what
is in use: `scope: platform` means the office has none of its own.

`document-look` on the first page of the source, and on a page with a table, shows what
an import cannot read. Go through the page in this order and write down each:

1. header and footer: what stands where
2. title: size against the text, upper or lower case, alignment, colour, space above
3. left edge and column
4. table: head, lines, fill
5. key figures
6. pictures
7. page number

Each goes into a choice or into a sentence of the words. `notes` of the import names what
it saw and had no slot for: those belong into the words too.

## Draft

`design-system-get` `view: import` with up to four `documentId`s answers a `design`,
a `readme` and `sources`, which names the file each slot comes from. A slot whose
source is null is the platform's default and not the office's: decide it to go with
what you saw. Never pass a default off as something you found.

- **Colour.** Few. `accent` is the office's one signal colour; `ink`, `text`,
  `muted` and `band` carry the page. Take a brand colour exactly as it is, light ones
  too: areas and marks use it as given, and text gets a darker tone of it by itself.
  `lifted` lists the other colours that were too light to read and what they became.
- **Files.** Each found file has a `documentId`, a `path` and often a `slot`. To use
  it, pass `{documentId, path}` in `fromDocuments` and write the `path` into that slot
  of `design` (`assets.logo`, `templates.docx`). A logo that is a picture (PNG, JPEG)
  comes wrapped as an SVG and works like one. A Word template keeps its page, header,
  footer and styles in every Word file; the choices fill what it leaves open. A face goes into
  `type.heading.files` or `type.body.files` under its weight, with `family` and
  `weight` to match.
- **Fonts and licences.** Use a face only when its file is whole (`subset` is not
  true) and `embedding` is `installable` or `editable`; say in the `licence` what
  you know. Whether the office's licence allows embedding is the person's to
  confirm: leave `embed` false until they do. Without a usable file, name one of the
  families that come with the product in `family`, and its files and licence are put
  in: Archivo (clear, technical), IBM Plex Sans (open, exact), Source Serif 4 (calm,
  bookish), EB Garamond (classic). Take the one closest to theirs. A look of its own in
  the standard face is only the standard look in another colour.
- **Name.** `name` is the office's own name, or the project's: it is printed on the pages.
- **Design language.** `language` in `design` says how this office designs, in seven
  choices. Set all of them, read off what you saw in their file and not off what you
  would choose:

  | Choice | One of |
  |---|---|
  | `titles` | `quiet`, `strong` |
  | `align` | `left`, `center`: the title of a document, slide or sheet |
  | `accent` | `findings`, `figures`, `titles`: the one job of the colour |
  | `tables` | `lines`, `bands`, `grid`, `head` (head row filled with the accent) |
  | `figures` | `band`, `plain` (no ground, no box) |
  | `corners` | `square`, `round` |
  | `logo` | `top-left`, `top-right`, `bottom-left`, `bottom-right`; the page number takes the other side |
- **Their own words.** What no choice covers goes into `readme`, in a few plain
  sentences in their language: titles in lower case, photos to the edge, what this
  office never does. These words come before the choices and before every style rule of
  the format skills, so write only what the file shows or the person said, never your
  own taste. Nothing to say: leave it empty.

Start each draft from the one before it, with the same `from` and `fromDocuments`,
because nothing is stored until a draft is accepted.

## Look at your own draft

1. `design-system-get` `view: check` until it is `accepted`; each of its `problems`
   names the slot.
2. `view: draft-preview` with `format: pdf`, and with `format: pptx` when the office
   presents. Each answers a `stagedFileId`.
   The samples show slots and choices, never the words. For a wish that lives in the
   words, make one page yourself with `script-run` in the draft's look, and look at
   that. If you could not, tell the person which wish the pages do not show.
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

Write at most three sentences beside it, because the pages speak for themselves: which
file it came from, what you decided yourself, and the one thing that is theirs to
settle, such as a font licence. Do not list the colours, what changes or what happens
next: the card shows all of it.

## The next round

"Calmer", "the red is too loud", "more like our last report": turn the wish into
slots, change those and leave the rest exactly as it was. Then check, look and
propose the new draft; it takes the place of the earlier one. Say what you changed,
in their words. After a `create` was applied, later changes are `update`s of that
system.$b$,
  $m${"agents":"researcher","title":"Designing the office's look"}$m$::jsonb,
  true, 'always', '188080ffc39974d5e00a8a98d4b38fbf7efa8822de4f8209a2345ee625f0b37e', 'migration'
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

## Start from a file of theirs

A person shows you their look faster than they can describe it. So the file comes first,
before any search and before any question about taste.

- **They attached one.** That is the source. Ask nothing and search nothing: look at
  it, import it, draft. If it cannot be opened or holds nothing to take over, say so at
  once in one sentence and ask for another.
- **They attached none.** One `ask_user` with one question, before you search: "Do you
  have a file that looks the way you want?", in their language, with `takes_file` and
  one option, "Start without one".
- **They start without one.** Look for yourself with `files-browse` and
  `document-list`: a letterhead, a template, a recent report, on the office shelf
  first. Found something good: use it and say which file it was. Found nothing: one
  last `ask_user`, "Which one feels like you?", with three directions
  an office like theirs would really choose. Each option: a `label` of two or three
  words, `colors` with paper, ink and accent in this order, and `face`. Make the three
  far apart, in typeface, paper and accent, and give each its own `language` when you
  draft it. The same call may carry one second question they can skip: "Is there
  something your office always does, or never does?" The answer goes into the words.

Never ask what the look is for, what must not change, or for the values of a slot. A
change to a look they have ("calmer", "our new blue") needs no question at all.

Say no plan and write no list of steps: one short sentence on what you are looking at
is enough until the draft stands.

`design-system-get` `view: resolved` (with `projectId` for a project's look) says what
is in use: `scope: platform` means the office has none of its own.

`document-look` on the first page of the source, and on a page with a table, shows what
an import cannot read. Go through the page in this order and write down each:

1. header and footer: what stands where
2. title: size against the text, upper or lower case, alignment, colour, space above
3. left edge and column
4. table: head, lines, fill
5. key figures
6. pictures
7. page number

Each goes into a choice or into a sentence of the words. `notes` of the import names what
it saw and had no slot for: those belong into the words too.

## Draft

`design-system-get` `view: import` with up to four `documentId`s answers a `design`,
a `readme` and `sources`, which names the file each slot comes from. A slot whose
source is null is the platform's default and not the office's: decide it to go with
what you saw. Never pass a default off as something you found.

- **Colour.** Few. `accent` is the office's one signal colour; `ink`, `text`,
  `muted` and `band` carry the page. Take a brand colour exactly as it is, light ones
  too: areas and marks use it as given, and text gets a darker tone of it by itself.
  `lifted` lists the other colours that were too light to read and what they became.
- **Files.** Each found file has a `documentId`, a `path` and often a `slot`. To use
  it, pass `{documentId, path}` in `fromDocuments` and write the `path` into that slot
  of `design` (`assets.logo`, `templates.docx`). A logo that is a picture (PNG, JPEG)
  comes wrapped as an SVG and works like one. A Word template keeps its page, header,
  footer and styles in every Word file; the choices fill what it leaves open. A face goes into
  `type.heading.files` or `type.body.files` under its weight, with `family` and
  `weight` to match.
- **Fonts and licences.** Use a face only when its file is whole (`subset` is not
  true) and `embedding` is `installable` or `editable`; say in the `licence` what
  you know. Whether the office's licence allows embedding is the person's to
  confirm: leave `embed` false until they do. Without a usable file, name one of the
  families that come with the product in `family`, and its files and licence are put
  in: Archivo (clear, technical), IBM Plex Sans (open, exact), Source Serif 4 (calm,
  bookish), EB Garamond (classic). Take the one closest to theirs. A look of its own in
  the standard face is only the standard look in another colour.
- **Name.** `name` is the office's own name, or the project's: it is printed on the pages.
- **Design language.** `language` in `design` says how this office designs, in seven
  choices. Set all of them, read off what you saw in their file and not off what you
  would choose:

  | Choice | One of |
  |---|---|
  | `titles` | `quiet`, `strong` |
  | `align` | `left`, `center`: the title of a document, slide or sheet |
  | `accent` | `findings`, `figures`, `titles`: the one job of the colour |
  | `tables` | `lines`, `bands`, `grid`, `head` (head row filled with the accent) |
  | `figures` | `band`, `plain` (no ground, no box) |
  | `corners` | `square`, `round` |
  | `logo` | `top-left`, `top-right`, `bottom-left`, `bottom-right`; the page number takes the other side |
- **Their own words.** What no choice covers goes into `readme`, in a few plain
  sentences in their language: titles in lower case, photos to the edge, what this
  office never does. These words come before the choices and before every style rule of
  the format skills, so write only what the file shows or the person said, never your
  own taste. Nothing to say: leave it empty.

Start each draft from the one before it, with the same `from` and `fromDocuments`,
because nothing is stored until a draft is accepted.

## Look at your own draft

1. `design-system-get` `view: check` until it is `accepted`; each of its `problems`
   names the slot.
2. `view: draft-preview` with `format: pdf`, and with `format: pptx` when the office
   presents. Each answers a `stagedFileId`.
   The samples show slots and choices, never the words. For a wish that lives in the
   words, make one page yourself with `script-run` in the draft's look, and look at
   that. If you could not, tell the person which wish the pages do not show.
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

Write at most three sentences beside it, because the pages speak for themselves: which
file it came from, what you decided yourself, and the one thing that is theirs to
settle, such as a font licence. Do not list the colours, what changes or what happens
next: the card shows all of it.

## The next round

"Calmer", "the red is too loud", "more like our last report": turn the wish into
slots, change those and leave the rest exactly as it was. Then check, look and
propose the new draft; it takes the place of the earlier one. Say what you changed,
in their words. After a `create` was applied, later changes are `update`s of that
system.
$f$, 'UTF8'), 8059, '31c85eec4849de0628507993b19688b077934b4b2a2a3f9c3d09fb10c30af1a4', true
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
