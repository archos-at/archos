-- 0359: an office's design language reaches its files. The format skills carried the
-- house's own taste as rules; now the choices and words in the office's README come
-- first, and the scripts draw titles, key figures, tables and corners as chosen.
-- A look without choices comes out as before.
--
-- The text is edited as 0357 edited it: only the words below are replaced, so an
-- edit made in Platform -> Skills around them is kept.

DO $$
DECLARE
  edit record;
  found uuid[];
  edited uuid[] := '{}';
BEGIN
  FOR edit IN
    SELECT "skill", "path", "old", "new" FROM (VALUES
      ('document-design', 'SKILL.md', $o0$A template or a look the person hands over in the conversation wins over
it.
$o0$, $n0$A template or a look the person hands over in the conversation wins over
it.

**The office's design language comes before every style rule in this skill and
in the format skills.** Its README says how its titles stand out, what the accent is
for, how its tables and corners look, and adds the office's own words. Where they
differ from what follows, they hold; what follows fills what the office left
open. Readable text, honest charts and nothing invented hold in every office.
$n0$),
      ('document-design', 'SKILL.md', $o1$- **The accent appears once, on the finding**, beside a word that says what it
  is; used twice, it no longer points anywhere.$o1$, $n1$- **The accent marks the finding**, once, beside a word that says what it is;
  used twice, it no longer points anywhere. An office that gives it to its titles
  or key figures uses it there on every page.$n1$),
      ('document-design', 'SKILL.md', $o2$Each of these makes a file look generated and gets it redone by hand:$o2$, $n2$Unless the office's own words ask for it, each of these makes a file look
generated and gets it redone by hand:$n2$),
      ('pptx', 'SKILL.md', $o3$from nowhere else. A template or look the person hands over wins.
`slideDesign()` gives `color(slot)` as hex, `series`, `size` (`type.slide`),
`font` and `locale`.$o3$, $n3$from nowhere else. A template or look the person hands over wins. The design
language in the README comes before every style rule below.
`slideDesign()` gives `color(slot)` as hex, `series`, `size` (`type.slide`),
`font`, `locale`, and the language as options to spread: `title` (face and
colour of a title), `figure` (colour of a key figure), `card` (corner radius;
`cardShape` is its shape) and `tables`.$n3$),
      ('pptx', 'SKILL.md', $o4$| `ink` | titles, key figures, a diagram's filled node;$o4$, $n4$| `ink` | titles and key figures, unless the README gives them `accent`; a diagram's filled node;$n4$),
      ('pptx', 'SKILL.md', $o5$| `accent` | the one thing to see first |$o5$, $n5$| `accent` | the one thing to see first, and what the README gives it to |$n5$),
      ('pptx', 'SKILL.md', $o6$`lineStrong` to tell what is from what is proposed, square, no shadow; a$o6$, $n6$`lineStrong` to tell what is from what is proposed, in the office's `cardShape`, no shadow; a$n6$),
      ('pptx', 'SKILL.md', $o7$shadows, rounded corners, 3D charts,$o7$, $n7$shadows, rounded corners the office did not choose, 3D charts,$n7$),
      ('pptx', 'scripts/deck.js', $o8$  const template = design.templates.pptx ?$o8$, $n8$  const language = design.language ?? {};
  const round = language.corners === "round";
  const template = design.templates.pptx ?$n8$),
      ('pptx', 'scripts/deck.js', $o9$strong: heavier("body"), mono: face("mono") },
$o9$, $n9$strong: heavier("body"), mono: face("mono") },
    title: { fontFace: language.titles === "strong" ? (weights("heading").at(-1)?.office ?? face("heading")) : face("heading"), color: language.accent === "titles" ? "accent" : "ink" },
    figure: { color: language.accent === "figures" ? "accent" : "ink" },
    cardShape: round ? "roundRect" : "rect",
    card: round ? { rectRadius: 0.06 } : {},
    tables: language.tables ?? "lines",
$n9$),
      ('pptx', 'scripts/example-deck.js', $o10$...coverTitle, y: 1.4, h: 1.9, ...heading("cover", { valign: "bottom" })$o10$, $n10$...coverTitle, y: 1.4, h: 1.9, ...heading("cover", { valign: "bottom", ...look.title })$n10$),
      ('pptx', 'scripts/example-deck.js', $o11$h: 0.95, ...heading("title") }, text$o11$, $n11$h: 0.95, ...heading("title", look.title) }, text$n11$),
      ('pptx', 'scripts/example-deck.js', $o12$...closingTitle, y: 2.2, h: 1.1, ...heading("cover", { valign: "bottom" })$o12$, $n12$...closingTitle, y: 2.2, h: 1.1, ...heading("cover", { valign: "bottom", ...look.title })$n12$),
      ('pptx', 'scripts/example-deck.js', $o13$slide.addShape(pptx.ShapeType.rect, { x, y, w, h, fill: kind$o13$, $n13$slide.addShape(look.cardShape, { x, y, w, h, ...look.card, fill: kind$n13$),
      ('pptx', 'scripts/example-deck.js', $o14$flow.addShape(pptx.ShapeType.rect, { ...node, fill$o14$, $n14$flow.addShape(look.cardShape, { ...node, ...look.card, fill$n14$),
      ('pptx', 'scripts/example-deck.js', $o15$].forEach(({ value, caption, tone = "ink" }, index)$o15$, $n15$].forEach(({ value, caption, tone = look.figure.color }, index)$n15$),
      ('pptx', 'scripts/example-deck.js', $o16$  const none = { type: "none" };
$o16$, $n16$  const none = { type: "none" };
  const hairline = { type: "solid", pt: 0.75, color: "line" };
  const edges = { lines: [none, none, hairline, none], bands: [none, none, none, none], grid: [hairline, hairline, hairline, hairline] }[look.tables];
$n16$),
      ('pptx', 'scripts/example-deck.js', $o17$border: [none, none, { type: "solid", pt: 0.75, color: "line" }, none], ...options$o17$, $n17$border: edges, ...options$n17$),
      ('pptx', 'scripts/example-deck.js', $o18$      ...groups.map(([code, name, planned, estimated]) => [$o18$, $n18$      ...groups.map(([code, name, planned, estimated], row) => [$n18$),
      ('pptx', 'scripts/example-deck.js', $o19$color: estimated - planned > 10000 ? "accent" : "text" }),
      ]),$o19$, $n19$color: estimated - planned > 10000 ? "accent" : "text" }),
      ].map(({ text: content, options }) => ({ text: content, options: look.tables === "bands" && row % 2 === 1 ? { ...options, fill: { color: "band" } } : options }))),$n19$),
      ('docx', 'scripts/report.js', $o20$  const none = { style: BorderStyle.NONE, size: 0, color: "auto" };
  const last = rows.length - 1;
$o20$, $n20$  const none = { style: BorderStyle.NONE, size: 0, color: "auto" };
  const last = rows.length - 1;
  const tables = look.design.language?.tables ?? "lines";
  const side = tables === "grid" ? rule("line", 4) : none;
  const inset = tables === "lines" ? 0 : 100;
$n20$),
      ('docx', 'scripts/report.js', $o21$        margins: { top: 60, bottom: 60, left: 0, right: c === row.length - 1 ? 0 : 120 },
$o21$, $n21$        margins: { top: 60, bottom: 60, left: inset, right: c === row.length - 1 ? inset : 120 },
        ...(tables === "bands" && r % 2 === 1 && !(total && r === last) ? { shading: { type: ShadingType.CLEAR, color: "auto", fill: look.color("band") } } : {}),
$n21$),
      ('docx', 'scripts/report.js', $o22$          top: total && r === last ? rule("ink", 6) : none,
          bottom: r === 0 ? rule("lineStrong", 6) : total && r === last ? none : rule("line", 4),
          left: none,
          right: none,
$o22$, $n22$          top: total && r === last ? rule("ink", 6) : r === 0 ? side : none,
          bottom: r === 0 ? rule("lineStrong", 6) : total && r === last ? side : tables === "bands" ? none : rule("line", 4),
          left: side,
          right: side,
$n22$),
      ('docx', 'scripts/report.js', $o23$size: look.halfPoints("figure"), color: look.color("ink")$o23$, $n23$size: look.halfPoints("figure"), color: look.color(look.design.language?.accent === "figures" ? "accent" : "ink")$n23$),
      ('pdf', 'scripts/html-report.js', $o24$padding: 4mm 5mm; margin: 0 0 6mm; }$o24$, $n24$padding: 4mm 5mm; margin: 0 0 6mm; border-radius: var(--corner, 0); }$n24$),
      ('pdf', 'scripts/html-report.js', $o25$line-height: ${print.figure.leading}; color: var(--ink);$o25$, $n25$line-height: ${print.figure.leading}; color: var(--figure, var(--ink));$n25$),
      ('pdf', 'scripts/memo.js', $o26$  return { design, locale: manifest.locale, preamble: preamble + weights + PARTS };$o26$, $n26$  const { titles, accent, corners } = design.language ?? {};
  const { family: headingFamily, weight: heading } = design.type.heading;
  const heaviest = Math.max(heading, ...manifest.fonts.filter((font) => font.family === headingFamily && font.style === "normal").map((font) => font.weight));
  const language = [
    `#let title-tone = ${accent === "titles" ? "accent" : "ink"}`,
    `#let figure-tone = ${accent === "figures" ? "accent" : "ink"}`,
    `#let title-weight = ${titles === "strong" ? heaviest : heading}`,
    `#let corner = ${corners === "round" ? "1.5mm" : "0mm"}`,
  ].join("\n");
  return { design, locale: manifest.locale, preamble: `${preamble}${weights}${language}\n${PARTS}` };$n26$),
      ('pdf', 'scripts/memo.js', $o27$size: size.title, weight: weight.heading, fill: ink, title)$o27$, $n27$size: size.title, weight: title-weight, fill: title-tone, title)$n27$),
      ('pdf', 'scripts/memo.js', $o28$block(fill: band, inset:$o28$, $n28$block(fill: band, radius: corner, inset:$n28$),
      ('pdf', 'scripts/memo.js', $o29$size: size.figure, weight: weight.heading, fill: ink, value)$o29$, $n29$size: size.figure, weight: weight.heading, fill: figure-tone, value)$n29$),
      ('xlsx', 'scripts/room-schedule.js', $o30$  styles.title = { font: { name: heading, size: size("heading"), color: { argb: argb("ink") } }$o30$, $n30$  const { titles, accent, tables } = design.language ?? {};
  if (tables === "bands") styles.band = { type: "pattern", pattern: "solid", fgColor: { argb: argb("band") } };
  styles.title = { font: { name: titles === "strong" ? styles.header.font.name : heading, size: size("heading"), color: { argb: argb(accent === "titles" ? "accent" : "ink") } }$n30$),
      ('xlsx', 'scripts/room-schedule.js', $o31$size: size("figure"), color: { argb: argb("ink") }$o31$, $n31$size: size("figure"), color: { argb: argb(accent === "figures" ? "accent" : "ink") }$n31$),
      ('xlsx', 'scripts/room-schedule.js', $o32$      else place(cell, isNumber ? styles.number : styles.cell, isNumber ? numFmt : undefined);
$o32$, $n32$      else {
        place(cell, isNumber ? styles.number : styles.cell, isNumber ? numFmt : undefined);
        if (styles.band && (number - head) % 2 === 1) cell.fill = styles.band;
      }
$n32$)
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
