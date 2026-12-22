-- Reverse 0359: the words it replaced come back, wherever its own still stand.

DO $$
DECLARE
  edit record;
  found uuid[];
  edited uuid[] := '{}';
BEGIN
  FOR edit IN
    SELECT "skill", "path", "old", "new" FROM (VALUES
      ('xlsx', 'scripts/room-schedule.js', $o0$      else {
        place(cell, isNumber ? styles.number : styles.cell, isNumber ? numFmt : undefined);
        if (styles.band && (number - head) % 2 === 1) cell.fill = styles.band;
      }
$o0$, $n0$      else place(cell, isNumber ? styles.number : styles.cell, isNumber ? numFmt : undefined);
$n0$),
      ('xlsx', 'scripts/room-schedule.js', $o1$size: size("figure"), color: { argb: argb(accent === "figures" ? "accent" : "ink") }$o1$, $n1$size: size("figure"), color: { argb: argb("ink") }$n1$),
      ('xlsx', 'scripts/room-schedule.js', $o2$  const { titles, accent, tables } = design.language ?? {};
  if (tables === "bands") styles.band = { type: "pattern", pattern: "solid", fgColor: { argb: argb("band") } };
  styles.title = { font: { name: titles === "strong" ? styles.header.font.name : heading, size: size("heading"), color: { argb: argb(accent === "titles" ? "accent" : "ink") } }$o2$, $n2$  styles.title = { font: { name: heading, size: size("heading"), color: { argb: argb("ink") } }$n2$),
      ('pdf', 'scripts/memo.js', $o3$size: size.figure, weight: weight.heading, fill: figure-tone, value)$o3$, $n3$size: size.figure, weight: weight.heading, fill: ink, value)$n3$),
      ('pdf', 'scripts/memo.js', $o4$block(fill: band, radius: corner, inset:$o4$, $n4$block(fill: band, inset:$n4$),
      ('pdf', 'scripts/memo.js', $o5$size: size.title, weight: title-weight, fill: title-tone, title)$o5$, $n5$size: size.title, weight: weight.heading, fill: ink, title)$n5$),
      ('pdf', 'scripts/memo.js', $o6$  const { titles, accent, corners } = design.language ?? {};
  const { family: headingFamily, weight: heading } = design.type.heading;
  const heaviest = Math.max(heading, ...manifest.fonts.filter((font) => font.family === headingFamily && font.style === "normal").map((font) => font.weight));
  const language = [
    `#let title-tone = ${accent === "titles" ? "accent" : "ink"}`,
    `#let figure-tone = ${accent === "figures" ? "accent" : "ink"}`,
    `#let title-weight = ${titles === "strong" ? heaviest : heading}`,
    `#let corner = ${corners === "round" ? "1.5mm" : "0mm"}`,
  ].join("\n");
  return { design, locale: manifest.locale, preamble: `${preamble}${weights}${language}\n${PARTS}` };$o6$, $n6$  return { design, locale: manifest.locale, preamble: preamble + weights + PARTS };$n6$),
      ('pdf', 'scripts/html-report.js', $o7$line-height: ${print.figure.leading}; color: var(--figure, var(--ink));$o7$, $n7$line-height: ${print.figure.leading}; color: var(--ink);$n7$),
      ('pdf', 'scripts/html-report.js', $o8$padding: 4mm 5mm; margin: 0 0 6mm; border-radius: var(--corner, 0); }$o8$, $n8$padding: 4mm 5mm; margin: 0 0 6mm; }$n8$),
      ('docx', 'scripts/report.js', $o9$size: look.halfPoints("figure"), color: look.color(look.design.language?.accent === "figures" ? "accent" : "ink")$o9$, $n9$size: look.halfPoints("figure"), color: look.color("ink")$n9$),
      ('docx', 'scripts/report.js', $o10$          top: total && r === last ? rule("ink", 6) : r === 0 ? side : none,
          bottom: r === 0 ? rule("lineStrong", 6) : total && r === last ? side : tables === "bands" ? none : rule("line", 4),
          left: side,
          right: side,
$o10$, $n10$          top: total && r === last ? rule("ink", 6) : none,
          bottom: r === 0 ? rule("lineStrong", 6) : total && r === last ? none : rule("line", 4),
          left: none,
          right: none,
$n10$),
      ('docx', 'scripts/report.js', $o11$        margins: { top: 60, bottom: 60, left: inset, right: c === row.length - 1 ? inset : 120 },
        ...(tables === "bands" && r % 2 === 1 && !(total && r === last) ? { shading: { type: ShadingType.CLEAR, color: "auto", fill: look.color("band") } } : {}),
$o11$, $n11$        margins: { top: 60, bottom: 60, left: 0, right: c === row.length - 1 ? 0 : 120 },
$n11$),
      ('docx', 'scripts/report.js', $o12$  const none = { style: BorderStyle.NONE, size: 0, color: "auto" };
  const last = rows.length - 1;
  const tables = look.design.language?.tables ?? "lines";
  const side = tables === "grid" ? rule("line", 4) : none;
  const inset = tables === "lines" ? 0 : 100;
$o12$, $n12$  const none = { style: BorderStyle.NONE, size: 0, color: "auto" };
  const last = rows.length - 1;
$n12$),
      ('pptx', 'scripts/example-deck.js', $o13$color: estimated - planned > 10000 ? "accent" : "text" }),
      ].map(({ text: content, options }) => ({ text: content, options: look.tables === "bands" && row % 2 === 1 ? { ...options, fill: { color: "band" } } : options }))),$o13$, $n13$color: estimated - planned > 10000 ? "accent" : "text" }),
      ]),$n13$),
      ('pptx', 'scripts/example-deck.js', $o14$      ...groups.map(([code, name, planned, estimated], row) => [$o14$, $n14$      ...groups.map(([code, name, planned, estimated]) => [$n14$),
      ('pptx', 'scripts/example-deck.js', $o15$border: edges, ...options$o15$, $n15$border: [none, none, { type: "solid", pt: 0.75, color: "line" }, none], ...options$n15$),
      ('pptx', 'scripts/example-deck.js', $o16$  const none = { type: "none" };
  const hairline = { type: "solid", pt: 0.75, color: "line" };
  const edges = { lines: [none, none, hairline, none], bands: [none, none, none, none], grid: [hairline, hairline, hairline, hairline] }[look.tables];
$o16$, $n16$  const none = { type: "none" };
$n16$),
      ('pptx', 'scripts/example-deck.js', $o17$].forEach(({ value, caption, tone = look.figure.color }, index)$o17$, $n17$].forEach(({ value, caption, tone = "ink" }, index)$n17$),
      ('pptx', 'scripts/example-deck.js', $o18$flow.addShape(look.cardShape, { ...node, ...look.card, fill$o18$, $n18$flow.addShape(pptx.ShapeType.rect, { ...node, fill$n18$),
      ('pptx', 'scripts/example-deck.js', $o19$slide.addShape(look.cardShape, { x, y, w, h, ...look.card, fill: kind$o19$, $n19$slide.addShape(pptx.ShapeType.rect, { x, y, w, h, fill: kind$n19$),
      ('pptx', 'scripts/example-deck.js', $o20$...closingTitle, y: 2.2, h: 1.1, ...heading("cover", { valign: "bottom", ...look.title })$o20$, $n20$...closingTitle, y: 2.2, h: 1.1, ...heading("cover", { valign: "bottom" })$n20$),
      ('pptx', 'scripts/example-deck.js', $o21$h: 0.95, ...heading("title", look.title) }, text$o21$, $n21$h: 0.95, ...heading("title") }, text$n21$),
      ('pptx', 'scripts/example-deck.js', $o22$...coverTitle, y: 1.4, h: 1.9, ...heading("cover", { valign: "bottom", ...look.title })$o22$, $n22$...coverTitle, y: 1.4, h: 1.9, ...heading("cover", { valign: "bottom" })$n22$),
      ('pptx', 'scripts/deck.js', $o23$strong: heavier("body"), mono: face("mono") },
    title: { fontFace: language.titles === "strong" ? (weights("heading").at(-1)?.office ?? face("heading")) : face("heading"), color: language.accent === "titles" ? "accent" : "ink" },
    figure: { color: language.accent === "figures" ? "accent" : "ink" },
    cardShape: round ? "roundRect" : "rect",
    card: round ? { rectRadius: 0.06 } : {},
    tables: language.tables ?? "lines",
$o23$, $n23$strong: heavier("body"), mono: face("mono") },
$n23$),
      ('pptx', 'scripts/deck.js', $o24$  const language = design.language ?? {};
  const round = language.corners === "round";
  const template = design.templates.pptx ?$o24$, $n24$  const template = design.templates.pptx ?$n24$),
      ('pptx', 'SKILL.md', $o25$shadows, rounded corners the office did not choose, 3D charts,$o25$, $n25$shadows, rounded corners, 3D charts,$n25$),
      ('pptx', 'SKILL.md', $o26$`lineStrong` to tell what is from what is proposed, in the office's `cardShape`, no shadow; a$o26$, $n26$`lineStrong` to tell what is from what is proposed, square, no shadow; a$n26$),
      ('pptx', 'SKILL.md', $o27$| `accent` | the one thing to see first, and what the README gives it to |$o27$, $n27$| `accent` | the one thing to see first |$n27$),
      ('pptx', 'SKILL.md', $o28$| `ink` | titles and key figures, unless the README gives them `accent`; a diagram's filled node;$o28$, $n28$| `ink` | titles, key figures, a diagram's filled node;$n28$),
      ('pptx', 'SKILL.md', $o29$from nowhere else. A template or look the person hands over wins. The design
language in the README comes before every style rule below.
`slideDesign()` gives `color(slot)` as hex, `series`, `size` (`type.slide`),
`font`, `locale`, and the language as options to spread: `title` (face and
colour of a title), `figure` (colour of a key figure), `card` (corner radius;
`cardShape` is its shape) and `tables`.$o29$, $n29$from nowhere else. A template or look the person hands over wins.
`slideDesign()` gives `color(slot)` as hex, `series`, `size` (`type.slide`),
`font` and `locale`.$n29$),
      ('document-design', 'SKILL.md', $o30$Unless the office's own words ask for it, each of these makes a file look
generated and gets it redone by hand:$o30$, $n30$Each of these makes a file look generated and gets it redone by hand:$n30$),
      ('document-design', 'SKILL.md', $o31$- **The accent marks the finding**, once, beside a word that says what it is;
  used twice, it no longer points anywhere. An office that gives it to its titles
  or key figures uses it there on every page.$o31$, $n31$- **The accent appears once, on the finding**, beside a word that says what it
  is; used twice, it no longer points anywhere.$n31$),
      ('document-design', 'SKILL.md', $o32$A template or a look the person hands over in the conversation wins over
it.

**The office's design language comes before every style rule in this skill and
in the format skills.** Its README says how its titles stand out, what the accent is
for, how its tables and corners look, and adds the office's own words. Where they
differ from what follows, they hold; what follows fills what the office left
open. Readable text, honest charts and nothing invented hold in every office.
$o32$, $n32$A template or a look the person hands over in the conversation wins over
it.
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
