-- 0428: the platform skills state no limit, version or list the code already defines.
-- A skill is text no compiler reads: the deck skill gave six looks a turn while the code
-- allows twelve. What the operation, its refusal or its result says is taken out; what an
-- agent has to know beforehand stays and is compared with the code in
-- `bff/skills/stated-facts.integration.spec.ts`.
-- Written as 0424 wrote its edit, so a text a person changed in Platform -> Skills is kept.

DO $$
DECLARE
  edit record;
  found uuid[];
  edited uuid[] := '{}';
BEGIN
  FOR edit IN
    SELECT "skill", "path", "old", "new" FROM (VALUES
      ('ifc-spatial-reasoning', 'SKILL.md', $o1$measured correctly and leaves out the rooms that matter. A survey measures the
first 50 elements of its selection and says how many matched: one survey per
storey reaches them all.$o1$, $n1$measured correctly and leaves out the rooms that matter. A survey that did not
reach every element says how many matched: one survey per storey reaches them
all.$n1$),
      ('ifc-spatial-reasoning', 'SKILL.md', $o2$  `passageWidth` the clear passage, which is 15 to 25 % smaller. Where the
  passage is undecidable, the opening is only an upper bound.
- A storey height is about 30 cm more than the clear room height. A room
  height takes `clearHeight`.$o2$, $n2$  `passageWidth` the clear passage, which is smaller. Where the
  passage is undecidable, the opening is only an upper bound.
- A storey height includes the floor structure, so it is more than the clear
  room height. A room height takes `clearHeight`.$n2$),
      ('ifc-spatial-reasoning', 'references/pitfalls.md', $o3$`ClearWidth`, else the door's overall width less its lining. It is 15 to 25 %
  smaller than the opening, so an escape door$o3$, $n3$`ClearWidth`, else the door's overall width less its lining. It is
  smaller than the opening, so an escape door$n3$),
      ('ifc-spatial-reasoning', 'references/pitfalls.md', $o4$- **A storey height is about 30 cm above the clear room height**, the gap
  between failing and passing.$o4$, $n4$- **A storey height is more than the clear room height** by the floor
  structure, which can be the gap between failing and passing.$n4$),
      ('ifc-spatial-reasoning', 'references/pitfalls.md', $o5$on a 5 × 5 grid
  straight up,$o5$, $n5$on a grid of points
  straight up,$n5$),
      ('ifc-spatial-reasoning', 'references/pitfalls.md', $o6$  the total, which belongs in the answer. `survey` measures at most 50
  elements and names the total; for `balustrade`, `headroom`, `roomDepth` and
  `thresholdHeight` without an explicit `limit`, only **12**. Expecting forty
  doors and getting twelve rows means set `limit`.$o6$, $n6$  the total, which belongs in the answer. `survey` does the same, and stops
  earlier for measures that take long: fewer rows than matched means select
  more narrowly or set `limit`, as its hint says.$n6$),
      ('ifc-spatial-reasoning', 'references/chains.md', $o7$The budget runs out here first. If a selection misses,$o7$, $n7$If a selection misses,$n7$),
      ('code-mode', 'SKILL.md', $o8$`Promise.allSettled`, and return what failed with its reason. A run makes at
  most 50 calls in 180 seconds: page or split a longer job.$o8$, $n8$`Promise.allSettled`, and return what failed with its reason. Page or split a
  job that needs more calls than one run may make.$n8$),
      ('making-files', 'SKILL.md', $o9$  after 60 seconds (180 when it can call the agent's tools), and a
  conversation's runs go one at a time. One run returns at most 50 MB of files
  and 8 MiB of `value`, and uses at most 768 MiB of memory.$o9$, $n9$  after 60 seconds (180 when it can call the agent's tools), and a
  conversation's runs go one at a time. What is too large for a run is refused
  with the limit in the message.$n9$),
      ('making-files', 'SKILL.md', $o10$| `docx` 9.15 |$o10$, $n10$| `docx` |$n10$),
      ('making-files', 'SKILL.md', $o11$| `jszip` 3.10 |$o11$, $n11$| `jszip` |$n11$),
      ('making-files', 'SKILL.md', $o12$| `exceljs` 4.4 |$o12$, $n12$| `exceljs` |$n12$),
      ('making-files', 'SKILL.md', $o13$| `pptxgenjs` 4.0 |$o13$, $n13$| `pptxgenjs` |$n13$),
      ('making-files', 'SKILL.md', $o14$| `typst` 0.14 |$o14$, $n14$| `typst` |$n14$),
      ('making-files', 'SKILL.md', $o15$| `pdf-lib` 1.17 |$o15$, $n15$| `pdf-lib` |$n15$),
      ('making-files', 'SKILL.md', $o16$| `unpdf` 2.1 |$o16$, $n16$| `unpdf` |$n16$),
      ('making-files', 'SKILL.md', $o17$| `@cloudflare/puppeteer` 2.0 |$o17$, $n17$| `@cloudflare/puppeteer` |$n17$),
      ('making-files', 'SKILL.md', $o18$| `forme` 0.31 |$o18$, $n18$| `forme` |$n18$),
      ('making-files', 'SKILL.md', $o19$| `decimal.js` 10.6 |$o19$, $n19$| `decimal.js` |$n19$),
      ('making-files', 'SKILL.md', $o20$| `mathjs` 15.2 |$o20$, $n20$| `mathjs` |$n20$),
      ('making-files', 'SKILL.md', $o21$| `papaparse` 5.7 |$o21$, $n21$| `papaparse` |$n21$),
      ('making-files', 'SKILL.md', $o22$| `date-fns` 4.4 |$o22$, $n22$| `date-fns` |$n22$),
      ('making-files', 'SKILL.md', $o23$| `marked` 18.1 |$o23$, $n23$| `marked` |$n23$),
      ('making-files', 'SKILL.md', $o24$| `vega` 6.4, `vega-lite` 6.5, `vega-interpreter` 2.3 |$o24$, $n24$| `vega`, `vega-lite`, `vega-interpreter` |$n24$),
      ('making-files', 'SKILL.md', $o25$  `/drafts/<Name>.<ext>`); it takes Markdown, .docx, .xlsx, .pptx, .pdf, .svg, .png and .dxf. A file a$o25$, $n25$  `/drafts/<Name>.<ext>`). A file a$n25$),
      ('docx', 'SKILL.md', $o26$## What breaks a .docx (docx 9.15)$o26$, $n26$## What breaks a .docx$n26$),
      ('docx', 'SKILL.md', $o27$`paragraphs` (the first 40), `tables`$o27$, $n27$`paragraphs` (of a long file only the first ones), `tables`$n27$),
      ('pptx', 'SKILL.md', $o28$## What breaks a .pptx (pptxgenjs 4.0)$o28$, $n28$## What breaks a .pptx$n28$),
      ('pptx', 'SKILL.md', $o29$   `stagedFileId` script-run answered for the file): up to 16 numbered
   slides per image (`page=17` for more). Compare slides:$o29$, $n29$   `stagedFileId` script-run answered for the file); a longer deck takes
   another sheet from the next `page` on. Compare slides:$n29$),
      ('pptx', 'SKILL.md', $o30$where the sheet's 650 px leave a label,$o30$, $n30$where the sheet is too small to judge a label,$n30$),
      ('pptx', 'SKILL.md', $o31$a fix moves its neighbours. A turn holds
   six looks, three of them contact sheets.$o31$, $n31$a fix moves its neighbours. Every look
   says how many are left.$n31$),
      ('pdf', 'references/browser.md', $o32$close the browser in `finally`. At most 2 browsers and 10 pages a
  run.$o32$, $n32$close the browser in `finally`. Reuse one browser and its pages.$n32$),
      ('reading-drawings', 'SKILL.md', $o33$many are `issue-import` `from: list` (200, all or none); the marks$o33$, $n33$many are `issue-import` `from: list`; the marks$n33$),
      ('office-look', 'SKILL.md', $o34$`view: import` with up to four `documentId`s answers a `design`,$o34$, $n34$`view: import` with their `documentId`s answers a `design`,$n34$),
      ('office-look', 'SKILL.md', $o35$confirm: leave `embed` false until they do. Without a usable file, name one of the
  families that come with the product in `family`, and its files and licence are put
  in: Archivo (clear, technical), IBM Plex Sans (open, exact), Source Serif 4 (calm,
  bookish), EB Garamond (classic). Take the one closest to theirs.$o35$, $n35$confirm: leave `embed` false until they do. Without a usable file, name one of the
  families that come with the product in `family`, and its files and licence are put
  in: `describe-operation` of `design-system-get`, variant `check`, lists them at
  `design`. Take the one closest to theirs.$n35$),
      ('office-look', 'SKILL.md', $o36$- **Design language.** `language` in `design` says how this office designs, in seven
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
$o36$, $n36$- **Design language.** `language` in `design` says how this office designs, in the
  choices the same description lists. Set all of them, read off what you saw in their
  file and not off what you would choose. `align` is the title of a document, slide or
  sheet; `accent` the one job of the colour; `tables: head` a head row filled with the
  accent; `figures: plain` no ground and no box; the page number takes the side the
  `logo` leaves.
$n36$),
      ('detail-model-match', 'SKILL.md', $o37$One run may ask Archicad about 50 times, which is enough for some seven details: give the names in `later` to the next run as `only`.$o37$, $n37$One run has time for a few details only: give the names in `later` to the next run as `only`.$n37$),
      ('detail-model-match', 'SKILL.md', $o38$- Differences up to `room`, 3 mm, are not listed.$o38$, $n38$- Differences up to `room`, in mm, are not listed.$n38$),
      ('programme-rooms', 'SKILL.md', $o39$Up to 50 rooms are one card: the person sees them before they are drawn, and takes them back in one step. For more than 100 rooms give the run its longest time, through the door `timeoutSeconds: 180`.$o39$, $n39$A large programme becomes several cards: the person sees the rooms of each before they are drawn, and takes them back in one step. Give a run with several cards its longest time, through the door with `timeoutSeconds`.$n39$),
      ('mail-filing', 'SKILL.md', $o40$Twenty mails go in one round, the oldest first; `waitingAfterThisRound`$o40$, $n40$A round takes the oldest mails first; `waitingAfterThisRound`$n40$),
      ('model-stamps', 'SKILL.md', $o41$stretched: over 25 % is not a moved wall as a rule.$o41$, $n41$stretched: a change that large is not a moved wall as a rule.$n41$),
      ('plan-revision', 'SKILL.md', $o42$- Something moved by less than two centimetres: a change, or only drawn again?$o42$, $n42$- Something moved by very little: a change, or only drawn again?$n42$)
    ) AS "edit" ("skill", "path", "old", "new")
  LOOP
    WITH "changed" AS (
      UPDATE "platform_skill_files"
      SET "content" = convert_to(replace(convert_from("content", 'UTF8'), edit."old", edit."new"), 'UTF8')
      WHERE "is_text"
        AND "path" = edit."path"
        AND "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = edit."skill")
        AND strpos(convert_from("content", 'UTF8'), edit."old") > 0
      RETURNING "skill_id"
    )
    SELECT array_agg("skill_id") INTO found FROM "changed";
    edited := edited || coalesce(found, '{}');
    IF edit."path" = 'SKILL.md' THEN
      WITH "changed" AS (
        UPDATE "platform_skills"
        SET "body" = replace("body", edit."old", edit."new")
        WHERE "name" = edit."skill" AND strpos("body", edit."old") > 0
        RETURNING "id"
      )
      SELECT array_agg("id") INTO found FROM "changed";
      edited := edited || coalesce(found, '{}');
    END IF;
  END LOOP;

  UPDATE "platform_skill_files"
  SET
    "size" = octet_length("content"),
    "sha256" = encode(sha256("content"), 'hex')
  WHERE "is_text" AND "skill_id" = ANY(edited);

  UPDATE "platform_skills"
  SET "revision" = (
    SELECT encode(sha256(convert_to(string_agg("path" || ':' || "sha256", E'\n' ORDER BY "path" COLLATE "C"), 'UTF8')), 'hex')
    FROM "platform_skill_files"
    WHERE "skill_id" = "platform_skills"."id"
  )
  WHERE "id" = ANY(edited);

  INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
  SELECT "id", "name", 'files', "revision", "delivery", "published", 'migration'
  FROM "platform_skills"
  WHERE "id" = ANY(edited);
END
$$;
