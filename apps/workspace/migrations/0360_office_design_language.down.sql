-- Reverse 0360: the passages it replaced come back, a skill's scripts all or none.
-- Lossy for looks saved since: the earlier compiler refuses `language`, so the choices
-- go, an empty README gets one sentence, and the files made from the choices go.

DO $$
DECLARE
  edits jsonb;
  edit record;
  held text[];
  touched uuid;
  edited uuid[] := '{}';
BEGIN
  SELECT jsonb_agg(to_jsonb("passage")) INTO edits
  FROM (
    SELECT *, row_number() OVER () AS "at" FROM (VALUES
      ('xlsx', 'scripts/room-schedule.js', $o0$  if (language?.logo?.edge === "bottom") logo(sheet, workbook, language, last + 5, 3);

  await writeFile("/workspace/Room-schedule.xlsx", await excelFile(workbook, language));
$o0$, $n0$  const bytes = new Uint8Array(await workbook.xlsx.writeBuffer());
  await writeFile("/workspace/Room-schedule.xlsx", await applyTheme(bytes));
$n0$),
      ('xlsx', 'scripts/room-schedule.js', $o1$  const top = language?.logo?.edge === "top" ? logo(sheet, workbook, language, 1, 3) : 0;
  if (language) title(sheet, styles, top + 1, "Room schedule, House Linden Lane", 3);
  else {
    place(sheet.getCell("A1"), styles.title);
    sheet.getCell("A1").value = "Room schedule, House Linden Lane";
  }
  place(sheet.getCell(`A${top + 2}`), styles.note);
  sheet.getCell(`A${top + 2}`).value = "Net floor areas · 18.11.2026";

  const head = top + 7;
  const first = head + 1;
  const last = head + rooms.length;
  figures(sheet, styles, argb, top + 4, [
$o1$, $n1$  place(sheet.getCell("A1"), styles.title);
  sheet.getCell("A1").value = "Room schedule, House Linden Lane";
  place(sheet.getCell("A2"), styles.note);
  sheet.getCell("A2").value = "Net floor areas · 18.11.2026";

  const head = 7;
  const first = head + 1;
  const last = head + rooms.length;
  figures(sheet, styles, argb, 4, [
$n1$),
      ('xlsx', 'scripts/room-schedule.js', $o2$  const { language, styles, workbook, argb } = await excelDesign();
$o2$, $n2$  const { styles, workbook, argb } = await excelDesign();
$n2$),
      ('xlsx', 'scripts/room-schedule.js', $o3$      else {
        place(cell, isNumber ? styles.number : styles.cell, isNumber ? numFmt : undefined);
        if (styles.band && (number - head) % 2 === 1 && !(total && number === last)) cell.fill = styles.band;
      }
$o3$, $n3$      else place(cell, isNumber ? styles.number : styles.cell, isNumber ? numFmt : undefined);
$n3$),
      ('xlsx', 'scripts/room-schedule.js', $o4$    place(caption, { ...styles.note, alignment: { ...styles.note.alignment, indent: ground ? 1 : 0 } });
    if (ground) caption.fill = band;
$o4$, $n4$    place(caption, { ...styles.note, alignment: { ...styles.note.alignment, indent: 1 } });
    caption.fill = band;
$n4$),
      ('xlsx', 'scripts/room-schedule.js', $o5$    place(figure, finding ? { ...styles.figure, ...styles.figureFound } : styles.figure, numFmt);
    if (ground) figure.fill = band;
$o5$, $n5$    place(figure, styles.figure, numFmt);
    figure.fill = band;
$n5$),
      ('xlsx', 'scripts/room-schedule.js', $o6$  pairs.forEach(([value, label, numFmt, { finding = false } = {}], index) => {
$o6$, $n6$  pairs.forEach(([value, label, numFmt], index) => {
$n6$),
      ('xlsx', 'scripts/room-schedule.js', $o7$  if (language) Object.assign(styles, spokenStyles(language, styles, size));
  return { design, language, styles, workbook, argb };
}

function spokenStyles({ align, face, figures: ground, tone }, styles, size) {
  const font = ({ name, bold }, slot, hex) => ({ name, bold, size: size(slot), color: { argb: `FF${hex.slice(1).toUpperCase()}` } });
  return {
    title: { font: font(face.title, "title", tone.title), alignment: { vertical: "bottom", ...(align === "center" ? { horizontal: "centerContinuous" } : {}) } },
    figure: { ...styles.figure, font: font(face.heading, "figure", tone.figure), alignment: { ...styles.figure.alignment, indent: ground === "plain" ? 0 : 1 } },
    figureFound: { font: font(face.headingStrong, "figure", tone.finding) },
    ground: ground !== "plain",
  };
}

/** A sheet's title, no wider than its table: in the first cell, or centred over the table's columns where the office centres its titles. */
export function title(sheet, styles, row, text, columns = sheet.columnCount) {
  const centred = styles.title.alignment.horizontal === "centerContinuous";
  for (let column = 1; column <= (centred ? columns : 1); column += 1) place(sheet.getCell(row, column), styles.title);
  const room = pixelsOf(sheet, columns).reduce((sum, width) => sum + width, 0);
  const size = Math.max(styles.header.font.size, Math.min(styles.title.font.size, Math.floor((room * 72) / 96 / (text.length * 0.55))));
  for (let column = 1; column <= (centred ? columns : 1); column += 1) sheet.getCell(row, column).font = { ...styles.title.font, size };
  sheet.getCell(row, 1).value = text;
  sheet.getRow(row).height = size * 1.5;
}

const pixelsOf = (sheet, columns) => Array.from({ length: columns }, (_, index) => (sheet.getColumn(index + 1).width ?? 9) * 7 + 5);

/** The office's logo over the columns it stands above or below, in a row of its own; answers how many rows it took. */
export function logo(sheet, workbook, language, row, columns = sheet.columnCount) {
  if (!language?.logo) return 0;
  const { page, side, data } = language.logo;
  const pixels = (mm) => Math.round((mm / 25.4) * 96);
  const widths = pixelsOf(sheet, columns);
  let left = side === "left" ? 0 : Math.max(0, widths.reduce((sum, width) => sum + width, 0) - pixels(page.w));
  let column = 0;
  while (column < columns - 1 && left >= widths[column]) left -= widths[column++];
  const image = workbook.addImage({ base64: data.base64, extension: "png" });
  sheet.addImage(image, { tl: { nativeCol: column, nativeColOff: Math.round(left * 9525), nativeRow: row - 1, nativeRowOff: 0 }, ext: { width: pixels(page.w), height: pixels(page.h) }, editAs: "absolute" });
  sheet.getRow(row).height = (page.h / 25.4) * 72 + 8;
  return 1;
}

/** The finished file with the theme in, and the logo as the drawing it is. */
export async function excelFile(workbook, language) {
  return drawnLogo(await applyTheme(new Uint8Array(await workbook.xlsx.writeBuffer())), language?.logo);
}

/** Key figures, each `[value, label, numFmt]`; `[value, label, numFmt, { finding: true }]` is the one the reader must see first. */
export function figures(sheet, styles, argb, row, pairs, columns = pairs.length) {
  const band = { type: "pattern", pattern: "solid", fgColor: { argb: argb("band") } };
  const ground = styles.ground ?? true;
  for (let column = 1; ground && column <= columns; column += 1) {
$o7$, $n7$  return { design, styles, workbook, argb };
}

export function figures(sheet, styles, argb, row, pairs, columns = pairs.length) {
  const band = { type: "pattern", pattern: "solid", fgColor: { argb: argb("band") } };
  for (let column = 1; column <= columns; column += 1) {
$n7$),
      ('xlsx', 'scripts/room-schedule.js', $o8$  const [design, manifest, styles, language] = await Promise.all([json("design.json"), json("manifest.json"), json("build/xlsx-styles.json"), officeLanguage()]);
$o8$, $n8$  const [design, manifest, styles] = await Promise.all([json("design.json"), json("manifest.json"), json("build/xlsx-styles.json")]);
$n8$),
      ('xlsx', 'scripts/room-schedule.js', $o9$import { applyTheme, drawnLogo, officeLanguage } from "/workspace/skills/document-design/scripts/apply-theme.js";
$o9$, $n9$import { applyTheme } from "/workspace/skills/document-design/scripts/apply-theme.js";
$n9$),
      ('xlsx', 'SKILL.md', $o10$`excelFile`. `exceljs` drops charts, pivot tables, text boxes and form
$o10$, $n10$`applyTheme`. `exceljs` drops charts, pivot tables, text boxes and form
$n10$),
      ('xlsx', 'SKILL.md', $o11$- Save `await excelFile(workbook, language)`: the theme is in,
$o11$, $n11$- Save `new Uint8Array(await workbook.xlsx.writeBuffer())` through
  `applyTheme` from `/workspace/skills/document-design/scripts/apply-theme.js`,
$n11$),
      ('xlsx', 'SKILL.md', $o12$  styles a whole table, total row and frozen head included.
- The helpers follow the choices. Where the words ask for more, pass it as an option or build that part yourself; never keep a helper's look against the words.
- `title(sheet, styles, row, text, columns)` sets the title as the office does;
  `logo(sheet, workbook, language, row, columns)` puts its logo into a row of its
  own, above the title or below the source as `language.logo.edge` says, and
  answers the rows it took.
- A sheet others read opens on its title and a `note` line, then its key
  figures (`figures`, on the band or free; `{ finding: true }` as a fourth entry marks
  the one that is the finding), each a formula over the table: the title
$o12$, $n12$  styles a whole table, total row and frozen head included.
- A sheet others read opens on its title and a `note` line, then its key
  figures on the band (`figures`), each a formula over the table: the title
$n12$),
      ('xlsx', 'SKILL.md', $o13$| [`scripts/room-schedule.js`](scripts/room-schedule.js) | a room schedule in the design system: title, key figures, table with its total, filter, print setup and source line; `excelDesign`, `title`, `styleTable`, `place`, `figures`, `logo` and `excelFile` to import |
$o13$, $n13$| [`scripts/room-schedule.js`](scripts/room-schedule.js) | a room schedule in the design system: title, key figures, table with its total, filter, print setup and source line; `excelDesign`, `styleTable`, `place` and `figures` to import |
$n13$),
      ('pptx', 'scripts/read.js', $o14$      .filter((other) => overlap(shape.outline, other.outline) > TOUCH && !standsOn(shape, other))
$o14$, $n14$      .filter((other) => overlap(shape.outline, other.outline) > TOUCH)
$n14$),
      ('pptx', 'scripts/read.js', $o15$  shape.frame && shape.kind === "picture" ? "the logo" : shape.frame ? `the footer ${quote(shape.text)}` : shape.ph?.type === "sldNum" ? "the page number" : shape.kind === "table" ? `the table ${quote(shape.text)}` : shape.kind === "chart" ? "a chart" : shape.text ? quote(shape.text) : `a ${shape.kind}`;
const reads = (shape) => shape.ink && (shape.text || shape.kind === "chart" || shape.kind === "picture");
const within = (a, b) => a.x >= b.x - TOUCH && a.y >= b.y - TOUCH && a.x + a.w <= b.x + b.w + TOUCH && a.y + a.h <= b.y + b.h + TOUCH;
const standsOn = (shape, other) => [[shape, other], [other, shape]].some(([text, picture]) => picture.kind === "picture" && !picture.frame && text.kind !== "picture" && !text.frame && within(text.ink, picture.ink));
$o15$, $n15$  shape.frame ? `the footer ${quote(shape.text)}` : shape.ph?.type === "sldNum" ? "the page number" : shape.kind === "table" ? `the table ${quote(shape.text)}` : shape.kind === "chart" ? "a chart" : shape.text ? quote(shape.text) : `a ${shape.kind}`;
const reads = (shape) => shape.ink && (shape.text || shape.kind === "chart");
$n15$),
      ('pptx', 'scripts/read.js', $o16$    return chosen.get(key);
  };
}

/** Sets a text in one of the design system's faces: how many lines it takes in `width` inches, and whether a word had to break. */
export async function textMeter() {
  const face = await designFaces();
  return (text, { fontFace, fontSize, bold = false }, width) => {
    const advance = face(fontFace, bold, false);
    const run = (part) => ({ space: /\s/.test(part[0]), widths: [...part].map((char) => (advance(char.codePointAt(0)) * fontSize) / 72), chars: [...part], size: fontSize });
    const atoms = String(text).split("\n").flatMap((line, index) => [...(index ? [{ br: true, size: fontSize }] : []), ...(line.match(/\s+|\S+/g) ?? []).map(run)]);
    return { lines: linesOf(atoms, () => width).length, broken: atoms.some((atom) => !atom.br && !atom.space && atom.widths.reduce((sum, value) => sum + value, 0) > width) };
$o16$, $n16$    return chosen.get(key);
$n16$),
      ('pptx', 'scripts/example-deck.js', $o17$  const lines = columns({ ...stage, y: top + 0.2, h: Math.min(4 * 0.46, stage.h - 0.2) }, 2, 0.5).flatMap((column) => rows(column, 4, 0));
$o17$, $n17$  const lines = columns({ ...stage, y: top + 0.2, h: 4 * 0.46 }, 2, 0.5).flatMap((column) => rows(column, 4, 0));
$n17$),
      ('pptx', 'scripts/example-deck.js', $o18$    const shade = mark === "deadline" ? tone.finding : "ink";
    const dated = Math.min(...dates.map(([day]) => fit(day, "title", { w, h: 0.6 }, look.figure)));
    timeline.addShape(pptx.ShapeType.ellipse, { x, y: axis - dot / 2, w: dot, h: dot, fill: { color: mark === "deadline" ? tone.mark : "ink" }, line: { type: "none" } });
    if (mark) put(timeline, mark, { x, y: axis - 1.15, w, h: 0.3 }, text("small", { fontSize: label, color: mark === "deadline" ? tone.finding : "muted", ...(spoken && mark === "deadline" ? look.strong : {}) }));
    put(timeline, date, { x, y: axis - 0.85, w, h: 0.6 }, heading("title", { fontSize: dated, color: shade, valign: "bottom" }));
$o18$, $n18$    const tone = mark === "deadline" ? "accent" : "ink";
    timeline.addShape(pptx.ShapeType.ellipse, { x, y: axis - dot / 2, w: dot, h: dot, fill: { color: tone }, line: { type: "none" } });
    if (mark) put(timeline, mark, { x, y: axis - 1.15, w, h: 0.3 }, text("small", { fontSize: label, color: mark === "deadline" ? "accent" : "muted" }));
    put(timeline, date, { x, y: axis - 0.85, w, h: 0.6 }, heading("title", { color: tone, valign: "bottom" }));
$n18$),
      ('pptx', 'scripts/example-deck.js', $o19$    put(cards, name, { ...inner, y: inner.y + 0.6, h: 0.45 }, heading("title", { fontSize: named }));
$o19$, $n19$    put(cards, name, { ...inner, y: inner.y + 0.6, h: 0.45 }, heading("title"));
$n19$),
      ('pptx', 'scripts/example-deck.js', $o20$    const inner = inset(decisions[index], 0.2);
    const named = fit(name, "title", { w: inner.w, h: 0.55 }, look.figure);
$o20$, $n20$    const inner = inset(decisions[index], 0.2);
$n20$),
      ('pptx', 'scripts/example-deck.js', $o21$  const decisions = columns({ ...stage, y: top + 0.1, h: Math.min(2.5, stage.h - 0.1) }, 3);
$o21$, $n21$  const decisions = columns({ ...stage, y: top + 0.1, h: 2.5 }, 3);
$n21$),
      ('pptx', 'scripts/example-deck.js', $o22$  flow.addShape(look.cardShape, { ...node, ...look.card, fill: { color: "ink" }, line: { type: "none" } });
$o22$, $n22$  flow.addShape(pptx.ShapeType.rect, { ...node, fill: { color: "ink" }, line: { type: "none" } });
$n22$),
      ('pptx', 'scripts/example-deck.js', $o23$    const { x, y, w, h } = inputs[index];
    const pad = Math.min(0.13, (h - 0.46) / 2);
    box(flow, inputs[index], "filled");
    put(flow, name, { x: x + 0.18, y: y + pad, w: w - 0.36, h: 0.27 }, heading("body"));
    put(flow, note, { x: x + 0.18, y: y + pad + 0.27, w: w - 0.36, h: 0.25 }, text("small", { fontSize: label, color: "muted" }));
$o23$, $n23$    const { x, y, w, h } = inputs[index];
    box(flow, inputs[index], "filled");
    put(flow, name, { x: x + 0.18, y: y + 0.13, w: w - 0.36, h: 0.27 }, heading("body"));
    put(flow, note, { x: x + 0.18, y: y + 0.4, w: w - 0.36, h: 0.25 }, text("small", { fontSize: label, color: "muted" }));
$n23$),
      ('pptx', 'scripts/example-deck.js', $o24$  const [needs, hub, opens] = columns({ ...stage, y: top + 0.45, h: Math.min(2.52, stage.h - 0.5) }, [2.6, 1.8, 2.6], 0.9);
$o24$, $n24$  const [needs, hub, opens] = columns({ ...stage, y: top + 0.45, h: 2.52 }, [2.6, 1.8, 2.6], 0.9);
$n24$),
      ('pptx', 'scripts/example-deck.js', $o25$  ];
  const table = pptx.addSlide({ masterName: "Content", sectionTitle: "Costs" });
  title(table, "Three cost groups, one far over budget.");
  const over = (difference) => ({ text: signed.format(difference), options: difference > 10000 ? { ...(spoken ? look.strong : {}), color: tone.finding } : {} });
  table.addTable(
    slideTable(look, [
      ["Group", "EUR net", "Budget", "Estimate", "Difference"],
      ...groups.map(([code, name, planned, estimated]) => [{ text: code, options: { color: "muted" } }, name, number.format(planned), number.format(estimated), over(estimated - planned)]),
      ["", "Total", number.format(budget), number.format(estimate), signed.format(estimate - budget)],
    ], { numeric: [2, 3, 4], total: true }),
$o25$, $n25$  ];
  const none = { type: "none" };
  const cell = (content, options = {}) => ({ text: content, options: { fontFace: font.body, fontSize: size.body, color: "text", valign: "middle", margin: [0, 0.1, 0, 0.1], border: [none, none, { type: "solid", pt: 0.75, color: "line" }, none], ...options } });
  const head = (content, align = "left") => cell(content, { fontFace: font.strong, color: "muted", fill: { color: "band" }, align, border: [none, none, none, none] });
  const total = (content, align = "left") => cell(content, { fontFace: font.strong, color: "ink", align, border: [{ type: "solid", pt: 1, color: "ink" }, none, none, none] });
  const table = pptx.addSlide({ masterName: "Content", sectionTitle: "Costs" });
  title(table, "Three cost groups, one far over budget.");
  table.addTable(
    [
      [head("Group"), head("EUR net"), head("Budget", "right"), head("Estimate", "right"), head("Difference", "right")],
      ...groups.map(([code, name, planned, estimated]) => [
        cell(code, { color: "muted" }),
        cell(name),
        cell(number.format(planned), { align: "right" }),
        cell(number.format(estimated), { align: "right" }),
        cell(signed.format(estimated - planned), { align: "right", color: estimated - planned > 10000 ? "accent" : "text" }),
      ]),
      [total(""), total("Total"), total(number.format(budget), "right"), total(number.format(estimate), "right"), total(signed.format(estimate - budget), "right")],
    ],
$n25$),
      ('pptx', 'scripts/example-deck.js', $o26$  const third = Math.min(2.15, stage.h - 0.8);
  const second = Math.min(1, third - 0.85);
  put(chart, `${number.format(31000)} EUR`, { ...aside, y: top + Math.min(0.2, second - 0.8), h: 0.7 }, heading("cover", { fontSize: fit(`${number.format(31000)} EUR`, "cover", { ...aside, h: 0.75 }, look.finding), ...look.finding, ...(spoken ? { valign: "bottom" } : {}) }));
  put(chart, "come from the heat pump the client asked for in place of a gas boiler.", { ...aside, y: top + second, h: 1 }, text("body"));
  put(chart, "Construction and outdoor works each stay within 2 % of their budget.", { ...aside, y: top + third, h: 0.8 }, text("body", { color: "muted" }));
$o26$, $n26$  put(chart, `${number.format(31000)} EUR`, { ...aside, y: top + 0.2, h: 0.7 }, heading("cover", { color: "accent" }));
  put(chart, "come from the heat pump the client asked for in place of a gas boiler.", { ...aside, y: top + 1, h: 1 }, text("body"));
  put(chart, "Construction and outdoor works each stay within 2 % of their budget.", { ...aside, y: top + 2.15, h: 0.8 }, text("body", { color: "muted" }));
$n26$),
      ('pptx', 'scripts/example-deck.js', $o27$    chartColors: overruns.map(([, value]) => (value === 31000 ? tone.mark : tone.rest)),
$o27$, $n27$    chartColors: overruns.map(([, value]) => (value === 31000 ? "accent" : series[0])),
$n27$),
      ('pptx', 'scripts/example-deck.js', $o28$    { value: signed.format(estimate - budget), caption: "Over budget, EUR net", finding: true },
  ];
  const large = Math.min(...amounts.map(({ value }) => fit(value, "cover", { w: thirds[0].w, h: 1 }, look.finding)));
  amounts.forEach(({ value, caption, finding }, index) => {
    const { x, w } = thirds[index];
    if (!spoken) rule(figures, x, top + 0.7, w, "lineStrong");
    put(figures, value, { x, y: top + 0.9, w, h: 0.7 }, heading("cover", { ...look.figure, fontSize: large, valign: spoken ? "bottom" : "top", ...(finding ? look.finding : {}) }));
$o28$, $n28$    { value: signed.format(estimate - budget), caption: "Over budget, EUR net", tone: "accent" },
  ].forEach(({ value, caption, tone = "ink" }, index) => {
    const { x, w } = thirds[index];
    rule(figures, x, top + 0.7, w, "lineStrong");
    put(figures, value, { x, y: top + 0.9, w, h: 0.7 }, heading("cover", { color: tone }));
$n28$),
      ('pptx', 'scripts/example-deck.js', $o29$  const ground = spoken && look.figures === "band" ? inset({ ...stage, y: top + 0.55, h: 1.75 }, 0.25) : null;
  const thirds = columns(ground ?? stage, 3);
  if (ground) box(figures, { x: area.x, y: top + 0.55, w: area.w, h: 1.75 }, "filled");
  const amounts = [
$o29$, $n29$  const thirds = columns(stage, 3);
  [
$n29$),
      ('pptx', 'scripts/example-deck.js', $o30$      { placeholder: { options: { name: "title", type: "title", ...closingBox, ...heading("cover", { valign: "bottom", ...look.title, fontSize: fit("Thank you.", "cover", closingBox) }) }, text: "" } },
      { placeholder: { options: { name: "next", type: "body", ...closingNext, y: centred ? 3.5 : 2.6, h: 0.7, ...text("small", { fontSize: label, ...(centred ? { align: "center" } : { align: "right", valign: "bottom" }) }) }, text: "" } },
$o30$, $n30$      { placeholder: { options: { name: "title", type: "title", ...closingTitle, y: 2.2, h: 1.1, ...heading("cover", { valign: "bottom" }) }, text: "" } },
      { placeholder: { options: { name: "next", type: "body", ...closingNext, y: 2.6, h: 0.7, ...text("small", { fontSize: label, align: "right", valign: "bottom" }) }, text: "" } },
$n30$),
      ('pptx', 'scripts/example-deck.js', $o31$    objects: [{ placeholder: { options: { name: "title", type: "title", ...head, ...heading("title", look.title) }, text: "" } }],
  });
  const [closingTitle, closingNext] = centred ? [area, area] : columns(area, [6, 4], 0);
  const closingBox = { ...closingTitle, y: 2.2, h: 1.1 };
$o31$, $n31$    objects: [{ placeholder: { options: { name: "title", type: "title", x: area.x, y: area.y, w: area.w, h: 0.95, ...heading("title") }, text: "" } }],
  });
  const [closingTitle, closingNext] = columns(area, [6, 4], 0);
$n31$),
      ('pptx', 'scripts/example-deck.js', $o32$      { placeholder: { options: { name: "title", type: "title", ...coverBox, ...heading("cover", { valign: "bottom", ...look.title, fontSize: fit(covers, "cover", coverBox) }) }, text: "" } },
      { placeholder: { options: { name: "meta", type: "body", ...coverMeta, y: centred ? 3.5 : 2.6, h: 0.7, ...text("small", { fontSize: label, color: "muted", ...(centred ? { align: "center" } : { align: "right", valign: "bottom" }) }) }, text: "" } },
$o32$, $n32$      { placeholder: { options: { name: "title", type: "title", ...coverTitle, y: 1.4, h: 1.9, ...heading("cover", { valign: "bottom" }) }, text: "" } },
      { placeholder: { options: { name: "meta", type: "body", ...coverMeta, y: 2.6, h: 0.7, ...text("small", { fontSize: label, color: "muted", align: "right", valign: "bottom" }) }, text: "" } },
$n32$),
      ('pptx', 'scripts/example-deck.js', $o33$  const covers = "Client meeting 4.\nCosts, decisions, dates.";
  const [coverTitle, coverMeta] = centred ? [area, area] : columns(area, [7, 3], 0);
  const coverBox = { ...coverTitle, y: spoken ? area.y : 1.4, h: spoken ? 3.3 - area.y : 1.9 };
$o33$, $n33$  const [coverTitle, coverMeta] = columns(area, [7, 3], 0);
$n33$),
      ('pptx', 'scripts/example-deck.js', $o34$    slide.addShape(look.cardShape, { x, y, w, h, ...look.card, fill: kind === "filled" ? { color: "band" } : { type: "none" }, line: kind === "filled" ? { type: "none" } : { color: "lineStrong", width: 0.75 } });
$o34$, $n34$    slide.addShape(pptx.ShapeType.rect, { x, y, w, h, fill: kind === "filled" ? { color: "band" } : { type: "none" }, line: kind === "filled" ? { type: "none" } : { color: "lineStrong", width: 0.75 } });
$n34$),
      ('pptx', 'scripts/example-deck.js', $o35$  const spoken = Boolean(look.language);
  const centred = look.title.align === "center";
  const { title: head, stage } = titled(["The estimate is 9 % over budget. One reason.", "Building services cause the overrun.", "Three cost groups, one far over budget.", "Three inputs decide the submission date.", "Two decisions are yours today. The third is ours.", "Five dates lead to the submission.", "Eight steps follow the submission."]);
  const top = stage.y;
$o35$, $n35$  const top = 1.6;
  const stage = { ...area, y: top, h: area.y + area.h - top };
$n35$),
      ('pptx', 'scripts/example-deck.js', $o36$  const { pptx, look, frame, area, layout, source, columns, rows, inset, fit, titled } = deck;
  const { size, font, tone } = look;
$o36$, $n36$  const { pptx, look, frame, area, layout, source, columns, rows, inset } = deck;
  const { size, font, series } = look;
$n36$),
      ('pptx', 'scripts/example-deck.js', $o37$import { newDeck, slideTable } from "/workspace/skills/pptx/scripts/deck.js";
$o37$, $n37$import { newDeck } from "/workspace/skills/pptx/scripts/deck.js";
$n37$),
      ('pptx', 'scripts/deck.js', $o38$      await writeFile(path, await drawnLogo(await embedFonts(await applyTheme(await pptx.write({ outputType: "uint8array" }), look.theme)), logo));
$o38$, $n38$      await writeFile(path, await embedFonts(await applyTheme(await pptx.write({ outputType: "uint8array" }), look.theme)));
$n38$),
      ('pptx', 'scripts/deck.js', $o39$    source,
    fit,
    titled,
    columns: (box, parts, gap = frame.gap) => split("x", "w", box, parts, gap),
$o39$, $n39$    source,
    columns: (box, parts, gap = frame.gap) => split("x", "w", box, parts, gap),
$n39$),
      ('pptx', 'scripts/deck.js', $o40$          ? [{ text: { text: footer, options: { ...foot.text, y: frame.footer, h: 0.25, ...look.strong, fontSize: look.size.small, color: on(dark, "ink"), margin: 0, valign: "top" } } }]
          : []),
        ...drawn(dark),
      ],
      slideNumber: { ...foot.number, y: frame.footer, h: 0.25, fontFace: look.font.body, fontSize: look.size.small, color: on(dark, "faint"), valign: "top", margin: [0, 0, 0, 0] },
$o40$, $n40$          ? [{ text: { text: footer, options: { x: frame.margin, y: frame.footer, w: area.w - 1, h: 0.25, fontFace: look.font.strong, fontSize: look.size.small, color: on(dark, "ink"), margin: 0, valign: "top" } } }]
          : []),
      ],
      slideNumber: { x: frame.w - frame.margin - 1, y: frame.footer, w: 1, h: 0.25, fontFace: look.font.body, fontSize: look.size.small, color: on(dark, "faint"), align: "right", valign: "top", margin: [0, 0, 0, 0] },
$n40$),
      ('pptx', 'scripts/deck.js', $o41$  const frame = { w: 10, h: 5.625, ...edge, footer: 5.625 - edge.bottom, source: 5.625 - edge.bottom - 0.4 };
  const logo = look.language?.logo;
  const mark = logo && Object.fromEntries(Object.entries(logo.slide).map(([key, value]) => [key, inch(value)]));
  if (logo?.edge === "top") frame.top = Math.max(frame.top, mark.y + mark.h + 0.15);
  const area = { x: frame.margin, y: frame.top, w: frame.w - 2 * frame.margin, h: frame.source - 0.15 - frame.top };
  const on = (dark, slot) => look.color(dark ? "paper" : slot);
  const foot = (() => {
    const [wide, narrow] = [area.w - 1, 1];
    const [left, right] = [frame.margin, frame.margin + area.w];
    if (!logo || (logo.edge === "top" && logo.number === "right")) return { text: { x: left, w: wide }, number: { x: right - narrow, w: narrow, align: "right" } };
    if (logo.edge === "top") return { text: { x: left + narrow, w: wide, align: "right" }, number: { x: left, w: narrow, align: "left" } };
    const room = area.w - mark.w - frame.gap - 0.5;
    return logo.number === "left"
      ? { text: { x: left + 0.5, w: room, align: "left" }, number: { x: left, w: 0.5, align: "left" } }
      : { text: { x: right - 0.5 - room, w: room, align: "right" }, number: { x: right - 0.5, w: 0.5, align: "right" } };
  })();
  const drawn = (dark) =>
    logo
      ? [
          ...(dark ? [{ rect: { x: mark.x - 0.08, y: mark.y - 0.06, w: mark.w + 0.16, h: mark.h + 0.12, fill: { color: look.color("paper") }, line: { type: "none" } } }] : []),
          { image: { ...mark, data: logo.data.base64, altText: "Logo" } },
        ]
      : [];
  /** The largest size up to `size[slot]` at which `text` stays inside the box, no word broken. */
  const fit = (text, slot, box, face = look.title) => {
    for (let size = look.size[slot]; size > look.size.body; size -= 1) {
      const { lines, broken } = look.meter(text, { ...face, fontSize: size }, box.w);
      if (!broken && (lines * size * 1.2) / 72 <= box.h) return size;
    }
    return look.size.body;
  };
  /** One title box and one content area for the whole deck, high enough for the longest of its titles at the office's size. */
  const titled = (titles = []) => {
    const lines = Math.max(1, ...titles.map((text) => look.meter(text, { ...look.title, fontSize: look.size.title }, area.w).lines));
    const h = Math.max(0.95, (lines * look.size.title * 1.2) / 72 + 0.05);
    const y = area.y + h + 0.2;
    return { title: { x: area.x, y: area.y, w: area.w, h }, stage: { ...area, y, h: area.y + area.h - y } };
  };
$o41$, $n41$  const frame = { w: 10, h: 5.625, ...edge, footer: 5.625 - edge.bottom, source: 5.625 - edge.bottom - 0.4 };
  const area = { x: frame.margin, y: frame.top, w: frame.w - 2 * frame.margin, h: frame.source - 0.15 - frame.top };
  const on = (dark, slot) => look.color(dark ? "paper" : slot);
$n41$),
      ('pptx', 'scripts/deck.js', $o42$    font: { heading: face("heading"), body: face("body"), strong: heavier("body"), mono: face("mono") },
    language,
    meter,
    tone,
    title: { ...(language ? named(language.face.title) : { fontFace: face("heading") }), color: tone.title, ...(language?.align === "center" ? { align: "center" } : {}) },
    figure: { ...(language ? named(language.face.heading) : { fontFace: face("heading") }), color: tone.figure },
    strong: language ? named(language.face.bodyStrong) : { fontFace: heavier("body") },
    finding: { ...(language ? named(language.face.headingStrong) : { fontFace: face("heading") }), color: tone.finding },
    cardShape: round ? "roundRect" : "rect",
    card: round ? { rectRadius: 0.06 } : {},
    tables: language?.tables ?? "lines",
    figures: language?.figures ?? "band",
  };
}

const NONE = { type: "none" };

/** Rows for `addTable` ruled as the office rules its tables. The first row is the head, `total` makes the last one the total; a cell is a string or `{ text, options }`. */
export function slideTable(look, rows, { numeric = [], total = false } = {}) {
  const { tables, language, size, font, strong, tone } = look;
  const rule = (color, pt = 0.75) => ({ type: "solid", pt, color });
  const hairline = rule("line");
  const [headRule, totalRule] = [language && tone.headRule ? rule("lineStrong", 1) : NONE, rule("ink", 1)];
  const last = rows.length - 1;
  const edges = (r) => {
    const isTotal = total && r === last;
    const beforeTotal = total && r === last - 1;
    const side = tables === "grid" ? hairline : NONE;
    const between = tables === "bands" ? NONE : hairline;
    const above = isTotal ? totalRule : r === 1 ? headRule : r === 0 ? side : NONE;
    const below = r === 0 ? headRule : language && beforeTotal ? totalRule : isTotal ? side : between;
    return [language || isTotal ? above : NONE, side, below, side];
  };
  const kind = (r) => {
    if (r === 0) return { ...strong, color: tone.headText, ...(tone.headGround ? { fill: { color: tone.headGround } } : {}) };
    if (total && r === last) return { ...strong, color: "ink" };
    return tables === "bands" && r % 2 === 0 ? { fill: { color: "band" } } : {};
  };
  return rows.map((row, r) =>
    row.map((given, c) => {
      const { text, options = {} } = typeof given === "object" && given !== null ? given : { text: String(given ?? "") };
      return { text, options: { fontFace: font.body, fontSize: size.body, color: "text", valign: "middle", margin: [0, 0.1, 0, 0.1], ...(numeric.includes(c) ? { align: "right" } : r === 0 || (total && r === last) ? { align: "left" } : {}), border: edges(r), ...kind(r), ...options } };
    }),
  );
}
$o42$, $n42$    font: { heading: face("heading"), body: face("body"), strong: heavier("body"), mono: face("mono") },
  };
}
$n42$),
      ('pptx', 'scripts/deck.js', $o43$  const color = (slot) => hex(design.color[slot].value);
  const round = language?.corners === "round";
  const named = ({ name, bold }) => ({ fontFace: name, ...(bold ? { bold } : {}) });
  const tone = language
    ? Object.fromEntries(Object.entries(language.tone).map(([part, value]) => [part, value && hex(value)]))
    : { title: "ink", figure: "ink", finding: "accent", accentText: "accent", mark: "accent", rest: hex(design.color.series[0].value), headGround: "band", headText: "muted" };
$o43$, $n43$  const color = (slot) => hex(design.color[slot].value);
$n43$),
      ('pptx', 'scripts/deck.js', $o44$  const [design, manifest, language, meter] = await Promise.all([json("design.json"), json("manifest.json"), officeLanguage(), textMeter()]);
$o44$, $n44$  const [design, manifest] = await Promise.all([json("design.json"), json("manifest.json")]);
$n44$),
      ('pptx', 'scripts/deck.js', $o45$import { applyTheme, drawnLogo, officeLanguage } from "/workspace/skills/document-design/scripts/apply-theme.js";
import { embedFonts } from "/workspace/skills/pptx/scripts/embed-fonts.js";
import { readDeck, textMeter } from "/workspace/skills/pptx/scripts/read.js";
$o45$, $n45$import { applyTheme } from "/workspace/skills/document-design/scripts/apply-theme.js";
import { embedFonts } from "/workspace/skills/pptx/scripts/embed-fonts.js";
import { readDeck } from "/workspace/skills/pptx/scripts/read.js";
$n45$),
      ('pptx', 'SKILL.md', $o46$  `tone.mark` on the one that matters, `tone.rest` on the others. A format code follows the viewer's Office
$o46$, $n46$  `accent` on the one that matters. A format code follows the viewer's Office
$n46$),
      ('pptx', 'SKILL.md', $o47$shadows, rounded corners the office did not choose, 3D charts, chartjunk, low contrast (`muted` on `band`
$o47$, $n47$shadows, rounded corners, 3D charts, chartjunk, low contrast (`muted` on `band`
$n47$),
      ('pptx', 'SKILL.md', $o48$The template look, which marks a deck as generated unless the office asks for it: a rule under the title,
$o48$, $n48$The template look, which marks a deck as generated: a rule under the title,
$n48$),
      ('pptx', 'SKILL.md', $o49$label each, the deciding one in `...look.finding`; cards, filled `band` beside outlined
`lineStrong` to tell what is from what is proposed, in the office's `cardShape`, no shadow; a
$o49$, $n49$label each, the deciding one in `accent`; cards, filled `band` beside outlined
`lineStrong` to tell what is from what is proposed, square, no shadow; a
$n49$),
      ('pptx', 'SKILL.md', $o50$Assertion-evidence: the title states the claim, the body proves it. Our defaults,
for what the office left open:
$o50$, $n50$Assertion-evidence: the title states the claim, the body proves it.
$n50$),
      ('pptx', 'SKILL.md', $o51$  a label with weight; better `...look.strong`), `font.mono` (file names, codes). Each weight is its own static face; `bold: true` fakes
  a smeared bold, except where the options above carry it.
$o51$, $n51$  a label with weight), `font.mono` (file names, codes). Each weight is its own static face; `bold: true` fakes
  a smeared bold.
$n51$),
      ('pptx', 'SKILL.md', $o52$| `accent` | what the README gives it to: as `tone.accentText` for text, as it is for an area |
| `accentSoft` | the ground under that one thing |
| `series` | chart series and categories, in order |

Our defaults, for what the office left open:
$o52$, $n52$| `accent` | the one thing to see first |
| `accentSoft` | the ground under that one thing |
| `series` | chart series and categories, in order |
$n52$),
      ('pptx', 'SKILL.md', $o53$| `ink` | titles and key figures, unless the README gives them `accent`; a diagram's filled node; as ground, the one slide that stands apart |
$o53$, $n53$| `ink` | titles, key figures, a diagram's filled node; as ground, the one slide that stands apart |
$n53$),
      ('pptx', 'SKILL.md', $o54$from nowhere else.

**Who decides the look, first to last:**

1. what the person says in this conversation, for this file
2. a template they give
3. the office's own words, in the README
4. its choices, in the README
5. the format skill

A lower line only fills what the higher ones leave open. The floors at the end of
the README hold against all of them: do the nearest thing that keeps the floor, and
say so in one sentence.

`slideDesign()` gives `color(slot)` as hex, `series`, `size` (`type.slide`),
`font`, `locale`, and the office's choices as options to spread: `title`, `figure`,
`finding` and `strong` (face, weight and colour), `card` (corner radius;
`cardShape` is its shape), `tables`, `figures` (`band`: key figures on a `band`
panel; `plain`: free) and `tone` (`finding`, `mark` and `rest` for a chart's bar that
matters and the others). `slideTable(look, rows, { numeric, total })` rules a table
as the office does. The helpers follow the choices. Where the words ask for more, pass it as an option or build that part yourself; never keep a helper's look against the words.
$o54$, $n54$from nowhere else. A template or look the person hands over wins.
`slideDesign()` gives `color(slot)` as hex, `series`, `size` (`type.slide`),
`font` and `locale`.
$n54$),
      ('pptx', 'SKILL.md', $o55$| [`scripts/deck.js`](scripts/deck.js) | `slideDesign()` reads the design system. `newDeck()` starts a deck: theme, faces, footer and page number on every layout, `source()` for a slide's source line, `columns()`, `rows()` and `inset()`, `save()` writes the theme in, embeds the faces used and returns `readDeck`'s findings. On its slides a colour may be a slot name (`color: "muted"`), every options object is copied (reuse is safe), a text box is `isTextBox`, table text is `text`, placeholders sit top left, charts start in the design system (your options win); a slip with one meaning is made right (a slide without `masterName` takes `Page`), and one without throws with the fix. `titled(titles)` answers one title box and the `stage` below it, high enough for the longest title; `fit(text, slot, box)` the largest size that stays in a box; the logo and the page number stand where the office puts them |
| [`scripts/embed-fonts.js`](scripts/embed-fonts.js) | `embedFonts(bytes)` embeds the faces a finished file uses |
| [`scripts/read.js`](scripts/read.js) | `readDeck(path)`: per slide its layout, text, charts, tables and pictures; whether the theme is in; leftover placeholder text, in charts too; `overlaps`: text and tables, measured as set (rotated, tables by their rows), that run into other text, a picture, the logo, the footer or past the edge, and by how much; `orphans`: a last line of one word |
$o55$, $n55$| [`scripts/deck.js`](scripts/deck.js) | `slideDesign()` reads the design system. `newDeck()` starts a deck: theme, faces, footer and page number on every layout, `source()` for a slide's source line, `columns()`, `rows()` and `inset()`, `save()` writes the theme in, embeds the faces used and returns `readDeck`'s findings. On its slides a colour may be a slot name (`color: "muted"`), every options object is copied (reuse is safe), a text box is `isTextBox`, table text is `text`, placeholders sit top left, charts start in the design system (your options win); a slip with one meaning is made right (a slide without `masterName` takes `Page`), and one without throws with the fix |
| [`scripts/embed-fonts.js`](scripts/embed-fonts.js) | `embedFonts(bytes)` embeds the faces a finished file uses |
| [`scripts/read.js`](scripts/read.js) | `readDeck(path)`: per slide its layout, text, charts, tables and pictures; whether the theme is in; leftover placeholder text, in charts too; `overlaps`: text and tables, measured as set (rotated, tables by their rows), that run into other text, the footer or past the edge, and by how much; `orphans`: a last line of one word |
$n55$),
      ('pdf', 'scripts/memo.js', $o56$  ([#data.over EUR], [Over budget], "finding"),
$o56$, $n56$  ([#data.over EUR], [Over budget]),
$n56$),
      ('pdf', 'scripts/memo.js', $o57$    ..pairs.pos().map(((value, label, ..mark)) => [#text(size: size.figure, weight: weight.heading, fill: ink, value) \ #text(size: size.small, fill: muted, label)])))
$o57$, $n57$    ..pairs.pos().map(((value, label)) => [#text(size: size.figure, weight: weight.heading, fill: ink, value) \ #text(size: size.small, fill: muted, label)])))
$n57$),
      ('pdf', 'scripts/memo.js', $o58$  const language = JSON.parse(await readFile(`${DESIGN}build/language.json`, "utf8").catch(() => "null"));
  return { design, language, locale: manifest.locale, preamble: `${preamble}${weights}${language ? spokenParts(language) : PARTS}` };
}

function spokenParts({ strongWeight, align, corner, figures, logo, titleWeight, tone }) {
  const sides = logo?.number === "left" ? (logo.edge === "top" ? "number; h(1fr); left" : 'number; h(1em); left; h(1fr)') : logo?.edge === "bottom" ? "h(1fr); left; h(1em); number" : "left; h(1fr); number";
  const [ground, inset] = figures === "band" ? ["band", "(x: 5mm, y: 4mm)"] : ["none", "(y: 1mm)"];
  return `
#let title-tone = rgb("${tone.title}")
#let figure-tone = rgb("${tone.figure}")
#let finding-tone = rgb("${tone.finding}")
#let accent-text = rgb("${tone.accentText}")
#let title-weight = ${titleWeight}
#let corner = ${corner}mm
#let footer-text(left) = context {
  set text(size: size.footer, fill: faint)
  let number = counter(page).display("1 / 1", both: true)
  ${sides}
}
#let doc-title(title, meta: none) = block(below: 2em, width: 100%, {
  set align(${align})
  set par(leading: 0.4em, spacing: 0.4em)
  text(font: font.heading, size: size.title, weight: title-weight, fill: title-tone, title)
  if meta != none { v(0.6em); text(size: size.small, fill: muted, meta) }
})
#let figures(..pairs) = block(fill: ${ground}, radius: corner, inset: ${inset}, width: 100%, below: 1.6em,
  grid(columns: pairs.pos().len(), column-gutter: 1fr,
    ..pairs.pos().map(((value, label, ..mark)) => { let found = mark.len() > 0; [#text(font: font.heading, size: size.figure, weight: if found { ${strongWeight} } else { weight.heading }, fill: if found { finding-tone } else { figure-tone }, value) \\ #text(size: size.small, fill: muted, label)] })))
#let finding(label, body) = block(fill: band, radius: corner, inset: (x: 5mm, y: 3.5mm), width: 100%, below: 1.4em,
  [#text(fill: finding-tone, weight: weight.strong, label) #h(0.4em) #body])
#let source(body) = block(above: 1.2em, text(size: size.small, fill: faint, body))
`;
$o58$, $n58$  return { design, locale: manifest.locale, preamble: preamble + weights + PARTS };
$n58$),
      ('pdf', 'scripts/html-report.js', $o59$    headerTemplate: logo ? logoTemplate(logo, logoPicture) : "<span></span>",
    footerTemplate: `<div style="font-family: ${escape(design.type.body.family)}, sans-serif; font-size: ${print.footer.size}pt; color: ${design.color.faint.value}; width: 100%; margin: 0 ${design.page.margin.side}mm; ${flow(logo)}"><span>${escape(left)}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
$o59$, $n59$    headerTemplate: "<span></span>",
    footerTemplate: `<div style="font-family: ${escape(design.type.body.family)}, sans-serif; font-size: ${print.footer.size}pt; color: ${design.color.faint.value}; width: 100%; margin: 0 ${design.page.margin.side}mm; display: flex; justify-content: space-between;"><span>${escape(left)}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
$n59$),
      ('pdf', 'scripts/html-report.js', $o60$.source { font-size: ${print.small.size}pt; color: var(--faint); }${spoken}`;
  const page = ({ title, lang, body }) =>
    `<!doctype html><html lang="${escape(lang)}"><head><meta charset="utf-8"><title>${escape(title)}</title><style>${css}${parts}</style></head><body>${body}</body></html>`;
  const logoPicture = logo ? Buffer.from(await readFile(DESIGN + logo.svg)).toString("base64") : "";
$o60$, $n60$.source { font-size: ${print.small.size}pt; color: var(--faint); }`;
  const page = ({ title, lang, body }) =>
    `<!doctype html><html lang="${escape(lang)}"><head><meta charset="utf-8"><title>${escape(title)}</title><style>${css}${parts}</style></head><body>${body}</body></html>`;
$n60$),
      ('pdf', 'scripts/html-report.js', $o61$.figures { display: flex; gap: 8mm; background: var(--band); padding: 4mm 5mm; margin: 0 0 6mm; border-radius: var(--corner, 0); }
.figures b { display: block; font-family: var(--font-heading); font-weight: ${design.type.heading.weight}; font-size: ${print.figure.size}pt; line-height: ${print.figure.leading}; color: var(--figure, var(--ink)); font-variant-numeric: tabular-nums; }
$o61$, $n61$.figures { display: flex; gap: 8mm; background: var(--band); padding: 4mm 5mm; margin: 0 0 6mm; }
.figures b { display: block; font-family: var(--font-heading); font-weight: ${design.type.heading.weight}; font-size: ${print.figure.size}pt; line-height: ${print.figure.leading}; color: var(--ink); font-variant-numeric: tabular-nums; }
$n61$),
      ('pdf', 'scripts/html-report.js', $o62$  const print = design.type.print;
  const language = JSON.parse(await readFile(`${DESIGN}build/language.json`, "utf8").catch(() => "null"));
  const logo = language?.logo;
  const spoken = !language ? "" : `
.figures { ${language.figures === "plain" ? "background: none; padding: 1mm 0;" : ""} }
.figures .found b { color: var(--finding); font-weight: ${language.strongWeight}; }
.finding { border: none; background: var(--band); border-radius: var(--corner); padding: 3.5mm 5mm; }
.finding strong { color: var(--finding); font-weight: ${language.titleWeight >= 600 ? language.titleWeight : 600}; }
.meta { text-align: ${language.align}; }`;
$o62$, $n62$  const print = design.type.print;
$n62$),
      ('pdf', 'scripts/html-report.js', $o63$
const logoTemplate = ({ page: { x, y, w } }, svg) =>
  `<img src="data:image/svg+xml;base64,${svg}" style="position: absolute; left: ${x}mm; top: ${y}mm; width: ${w}mm;">`;
const flow = (logo) => {
  const row = `display: flex; ${logo?.number === "left" ? "flex-direction: row-reverse; " : ""}`;
  if (logo?.edge !== "bottom") return `${row}justify-content: space-between;`;
  return `${row}gap: 4mm; justify-content: flex-end;`;
};

export async function htmlDesign() {
$o63$, $n63$
export async function htmlDesign() {
$n63$),
      ('pdf', 'scripts/html-report.js', $o64$import { Buffer } from "node:buffer";
import puppeteer from "@cloudflare/puppeteer";
$o64$, $n64$import puppeteer from "@cloudflare/puppeteer";
$n64$),
      ('pdf', 'references/typst.md', $o65$  `fill: muted`, `size: size.small`, never a value.
- The key figure that is the finding gets a third entry in `figures`:
  `([+39.000 EUR], [Over budget], "finding")`.
- Where the office made choices, `title-tone`, `figure-tone`, `finding-tone` and
  `accent-text` are its text colours by role: a finding takes `finding-tone`, text
  never `accent`. The logo is already on every page.
- The helpers follow the choices. Where the words ask for more, pass it as an option or build that part yourself; never keep a helper's look against the words.
$o65$, $n65$  `fill: muted`, `size: size.small`, never a value.
$n65$),
      ('pdf', 'references/browser.md', $o66$  page and sees none of its CSS.
- The key figure that is the finding: `<div class="found">` in `.figures`.
- Where the office made choices, `--title`, `--figure`, `--finding` and
  `--accent-text` are its text colours by role, `--mark` and `--rest` a chart's
  bar that matters and the others, `--corner` its corner; `footer(text)` brings the
  logo along.
- The helpers follow the choices. Where the words ask for more, pass it as an option or build that part yourself; never keep a helper's look against the words.
$o66$, $n66$  page and sees none of its CSS.
$n66$),
      ('docx', 'scripts/template.js', $o67$export const PLACEHOLDER = /\{(?:<[^>]+>)*\{((?:[A-Z_]|<[^>]+>)+)\}(?:<[^>]+>)*\}/g;

const SECTION = /<w:sectPr\b[^>]*?(?:\/>|>[\s\S]*?<\/w:sectPr>)/g;
const STYLE = /<w:style\b[^>]*>[\s\S]*?<\/w:style>/g;
const LINKED = /\b(r:(?:id|embed|link|pict))="([^"]+)"/g;
const RELS_ROOT = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
const attribute = (tag, name) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
const relsPath = (part) => part.replace(/([^/]+)$/, "_rels/$1.rels");

/** Page, margins and text width of the template's last section, in twips. */
export async function pageOf(zip) {
  const section = (await zip.file("word/document.xml").async("string")).match(SECTION)?.at(-1) ?? "";
  const size = section.match(/<w:pgSz\b[^>]*>/)?.[0];
  const margin = section.match(/<w:pgMar\b[^>]*>/)?.[0];
  if (!size || !margin) return null;
  const twips = (tag, name) => Math.abs(Number(attribute(tag, `w:${name}`) ?? 0));
  const [width, height] = [twips(size, "w"), twips(size, "h")];
  const sides = Object.fromEntries(["top", "right", "bottom", "left"].map((side) => [side, twips(margin, side)]));
  return { page: { size: { width, height }, margin: sides }, width: width - sides.left - sides.right };
}

const stylesOf = (xml) =>
  (xml.match(STYLE) ?? []).map((style) => ({
    style,
    type: attribute(style, "w:type"),
    id: attribute(style, "w:styleId"),
    name: (style.match(/<w:name\b[^>]*w:val="([^"]*)"/)?.[1] ?? "").toLowerCase(),
  }));

/** Word names a style's id in its own language ("berschrift1") and keeps its name ("heading 1"), so styles meet by name. */
function mergedStyles(own, template) {
  const theirs = stylesOf(template);
  const ids = new Map();
  const added = [];
  for (const entry of stylesOf(own)) {
    const same = theirs.find(({ type, name }) => type === entry.type && name === entry.name);
    const taken = !same && theirs.some(({ id }) => id === entry.id);
    ids.set(entry.id, same?.id ?? (taken ? `Office${entry.id}` : entry.id));
    if (!same) added.push(entry.style.replace(/\sw:default="[^"]*"/, ""));
  }
  const renamed = (xml) => xml.replace(/(w:styleId=|<w:(?:basedOn|next|link|pStyle|rStyle|tblStyle)\s+w:val=)"([^"]*)"/g, (match, head, id) => (ids.has(id) ? `${head}"${ids.get(id)}"` : match));
  return { styles: template.replace("</w:styles>", () => `${renamed(added.join(""))}</w:styles>`), renamed };
}

function mergedNumbering(own, template) {
  const highest = (xml, pattern) => Math.max(0, ...[...xml.matchAll(pattern)].map((match) => Number(match[1])));
  const [abstract, number] = [highest(template, /w:abstractNumId="(\d+)"/g) + 1, highest(template, /<w:num\b[^>]*w:numId="(\d+)"/g) + 1];
  const moved = own
    .replace(/\sw15:[A-Za-z]+="[^"]*"/g, "")
    .replace(/w:abstractNumId="(\d+)"/g, (_, id) => `w:abstractNumId="${Number(id) + abstract}"`)
    .replace(/<w:abstractNumId w:val="(\d+)"/g, (_, id) => `<w:abstractNumId w:val="${Number(id) + abstract}"`)
    .replace(/(<w:num\b[^>]*)w:numId="(\d+)"/g, (_, head, id) => `${head}w:numId="${Number(id) + number}"`);
  const abstracts = (moved.match(/<w:abstractNum\b[\s\S]*?<\/w:abstractNum>/g) ?? []).join("");
  const numbers = (moved.match(/<w:num\b[\s\S]*?<\/w:num>/g) ?? []).join("");
  const at = template.search(/<w:num\b/);
  const first = at < 0 ? template.lastIndexOf("</w:numbering>") : at;
  const placed = template.slice(0, first) + abstracts + template.slice(first);
  const end = placed.search(/<w:numIdMacAtCleanup\b|<\/w:numbering>/);
  return { numbering: placed.slice(0, end) + numbers + placed.slice(end), numbered: (xml) => xml.replace(/<w:numId w:val="(\d+)"/g, (match, id) => (id === "0" ? match : `<w:numId w:val="${Number(id) + number}"`)) };
}

/** A document written by `docx` set into the office's template: the template's page, header, footer, pictures and styles stay, and the document's own fill only what it leaves open. */
export async function intoTemplate(bytes, template) {
  const own = await JSZip.loadAsync(bytes);
  const zip = await JSZip.loadAsync(await template.generateAsync({ type: "uint8array" }));
  const text = async (from, path) => (await from.file(path)?.async("string")) ?? "";
  let types = await text(zip, "[Content_Types].xml");
  const ownTypes = await text(own, "[Content_Types].xml");
  const declare = (part, name) => {
    const override = ownTypes.match(new RegExp(`<Override\\b[^>]*PartName="/${part}"[^>]*>`))?.[0];
    const extension = part.slice(part.lastIndexOf(".") + 1);
    if (override) types = types.replace("</Types>", `${override.replace(`/${part}`, `/${name}`)}</Types>`);
    else if (!new RegExp(`Extension="${extension}"`, "i").test(types)) types = types.replace(/(<Types\b[^>]*>)/, `$1${ownTypes.match(new RegExp(`<Default\\b[^>]*Extension="${extension}"[^>]*>`, "i"))?.[0] ?? ""}`);
  };

  const { styles, renamed } = mergedStyles(await text(own, "word/styles.xml"), await text(zip, "word/styles.xml"));
  zip.file("word/styles.xml", styles);
  const ownNumbering = await text(own, "word/numbering.xml");
  const theirNumbering = await text(zip, "word/numbering.xml");
  const { numbering, numbered } = ownNumbering && theirNumbering ? mergedNumbering(ownNumbering, theirNumbering) : { numbering: ownNumbering, numbered: (xml) => xml };
  if (numbering) zip.file("word/numbering.xml", numbering);

  const documentRels = relsPath("word/document.xml");
  let links = (await text(zip, documentRels)) || RELS_ROOT;
  if (numbering && !theirNumbering) {
    declare("word/numbering.xml", "word/numbering.xml");
    links = links.replace("</Relationships>", '<Relationship Id="rIdOfficeNumbering" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>');
  }

  const carried = async (part, xml, prefix) => {
    const rels = await text(own, relsPath(part));
    const used = new Set([...xml.matchAll(LINKED)].map((match) => match[2]));
    const tags = [];
    for (const [tag] of rels.matchAll(/<Relationship\b[^>]*>/g)) {
      const id = attribute(tag, "Id");
      if (!used.has(id)) continue;
      const target = attribute(tag, "Target");
      const moved = tag.replace(`Id="${id}"`, `Id="${prefix}${id}"`);
      if (attribute(tag, "TargetMode") === "External") {
        tags.push(moved);
        continue;
      }
      const from = `word/${target.replace(/^\/word\//, "")}`;
      const to = from.replace(/([^/]+)$/, `office-$1`);
      if (/\/(?:header|footer)\d*\.xml$/.test(from)) {
        const inner = await carried(from, renamed(numbered(await text(own, from))), "");
        zip.file(to, inner.xml);
        if (inner.tags.length) zip.file(relsPath(to), RELS_ROOT.replace("</Relationships>", `${inner.tags.join("")}</Relationships>`));
      } else zip.file(to, await own.file(from).async("uint8array"));
      declare(from, to);
      tags.push(moved.replace(`Target="${target}"`, `Target="${to.slice("word/".length)}"`));
    }
    return { xml: xml.replace(LINKED, (match, name, id) => (used.has(id) ? `${name}="${prefix}${id}"` : match)), tags };
  };

  const theirs = await text(zip, "word/document.xml");
  const theirSection = theirs.match(SECTION)?.at(-1) ?? "<w:sectPr></w:sectPr>";
  const written = renamed(numbered(await text(own, "word/document.xml")));
  const at = written.lastIndexOf("<w:sectPr");
  const ownSection = written.slice(at).match(SECTION)[0];
  const open = ["header", "footer"].filter((kind) => !theirSection.includes(`<w:${kind}Reference`));
  const references = [...ownSection.matchAll(/<w:(header|footer)Reference\b[^>]*>/g)].filter((match) => open.includes(match[1])).map((match) => match[0]).join("");
  const body = await carried("word/document.xml", written.slice(0, at) + references, "rIdOffice");
  const cut = body.xml.length - (references ? body.xml.slice(body.xml.search(/<w:(?:header|footer)Reference\b/)).length : 0);
  const section = theirSection.replace(/\/>$/, "></w:sectPr>").replace(/(<w:sectPr\b[^>]*>)/, (head) => head + body.xml.slice(cut));
  const spaces = [...(theirs.match(/<w:document\b[^>]*>/)?.[0] ?? "").matchAll(/\sxmlns:([A-Za-z0-9]+)="[^"]*"/g)];
  const root = body.xml.match(/<w:document\b[^>]*>/)[0];
  const opened = root.replace(/>$/, `${spaces.filter((space) => !root.includes(`xmlns:${space[1]}=`)).map((space) => space[0]).join("")}>`);
  zip.file("word/document.xml", `${body.xml.slice(0, cut).replace(root, () => opened)}${section}</w:body></w:document>`);
  zip.file(documentRels, links.replace("</Relationships>", `${body.tags.join("")}</Relationships>`));
  zip.file("[Content_Types].xml", types.replace("wordprocessingml.template.main+xml", "wordprocessingml.document.main+xml"));
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
$o67$, $n67$export const PLACEHOLDER = /\{(?:<[^>]+>)*\{((?:[A-Z_]|<[^>]+>)+)\}(?:<[^>]+>)*\}/g;
$n67$),
      ('docx', 'scripts/report.js', $o68$  await writeFile("/workspace/Building-description.docx", await wordFile(look, doc));
$o68$, $n68$  await writeFile("/workspace/Building-description.docx", await applyTheme(await Packer.toBuffer(doc)));
$n68$),
      ('docx', 'scripts/report.js', $o69$        new Paragraph({ style: "Caption", ...(look.language?.align === "center" ? { alignment: AlignmentType.CENTER } : {}), children: [new TextRun("Building description · House Linden Lane · 18.11.2026")] }),
        figures(look, [[`${area.format(total)} m²`, "Usable floor area"], [rooms.length, "Rooms on two storeys"], ["05.12.2026", "Services offer due", { finding: true }]]),
$o69$, $n69$        new Paragraph({ style: "Caption", children: [new TextRun("Building description · House Linden Lane · 18.11.2026")] }),
        figures(look, [[`${area.format(total)} m²`, "Usable floor area"], [rooms.length, "Rooms on two storeys"], ["05.12.2026", "Services offer due"]]),
$n69$),
      ('docx', 'scripts/report.js', $o70$      ...pageFrame(look, "House Linden Lane · Building description"),
$o70$, $n70$      footers: {
        default: new Footer({
          children: [new Paragraph({
            alignment: AlignmentType.RIGHT,
            children: [new TextRun({
              children: ["House Linden Lane · Building description · ", PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES],
              size: look.halfPoints("footer"),
              color: look.color("faint"),
            })],
          })],
        }),
      },
$n70$),
      ('docx', 'scripts/report.js', $o71$  return { externalStyles: look.externalStyles, styles: { paragraphStyles: missing } };
}

function logoRun({ page: { x, y, w, h }, png, data }) {
  const emu = (mm) => Math.round(mm * 36000);
  const pixels = (mm) => Math.round((mm / 25.4) * 96);
  const name = "Logo";
  return new ImageRun({
    ...(png ? { type: "png", data: data.png } : { type: "svg", data: data.svg, fallback: { type: "png", data: data.png } }),
    transformation: { width: pixels(w), height: pixels(h) },
    altText: { name, title: name, description: name },
    floating: {
      horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: emu(x) },
      verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: emu(y) },
    },
  });
}

/** Header and footer of a section: the office's logo where it stands, and `text` with the page number on the other side. */
export function pageFrame(look, text) {
  const logo = look.language?.logo;
  const number = new TextRun({
    children: [`${text} · `, PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES],
    size: look.halfPoints("footer"),
    color: look.color("faint"),
  });
  const alignment = logo?.number === "left" ? AlignmentType.LEFT : AlignmentType.RIGHT;
  const footer = new Footer({ children: [new Paragraph({ alignment, children: [...(logo?.edge === "bottom" ? [logoRun(logo)] : []), number] })] });
  return {
    ...(logo?.edge === "top" ? { headers: { default: new Header({ children: [new Paragraph({ children: [logoRun(logo)] })] }) } } : {}),
    footers: { default: footer },
  };
}

/** The finished file: the design system's theme written in, or everything set into the office's own template. */
export async function wordFile(look, doc) {
  const bytes = await Packer.toBuffer(doc);
  return look.template ? intoTemplate(bytes, look.template) : applyTheme(bytes);
$o71$, $n71$  return { externalStyles: look.externalStyles, styles: { paragraphStyles: missing } };
$n71$),
      ('docx', 'scripts/report.js', $o72$export function finding(look, label, text) {
  if (look.language) {
    const edge = { style: BorderStyle.SINGLE, size: 4, color: look.color("band"), space: 6 };
    return new Paragraph({
      spacing: { before: 280, after: 280 },
      indent: { left: twips(2.4), right: twips(2.4) },
      shading: { type: ShadingType.CLEAR, color: "auto", fill: look.color("band") },
      border: { top: edge, left: edge, bottom: edge, right: edge },
      children: [new TextRun({ text: `${label}  `, ...look.strong, color: look.tone("finding") }), new TextRun(text)],
    });
  }
$o72$, $n72$export function finding(look, label, text) {
$n72$),
      ('docx', 'scripts/report.js', $o73$          new Paragraph({ style: "TableText", children: [new TextRun({ text: String(value), ...(finding && look.language ? look.figureFound : look.figure), size: look.halfPoints("figure"), color: look.tone(finding && look.language ? "finding" : "figure") })] }),
$o73$, $n73$          new Paragraph({ style: "TableText", children: [new TextRun({ text: String(value), font: look.face.heading, size: look.halfPoints("figure"), color: look.color("ink") })] }),
$n73$),
      ('docx', 'scripts/report.js', $o74$      children: pairs.map(([value, label, { finding = false } = {}], c) => new TableCell({
        width: { size: width, type: WidthType.DXA },
        ...(ground ? { shading: { type: ShadingType.CLEAR, color: "auto", fill: look.color("band") } } : {}),
$o74$, $n74$      children: pairs.map(([value, label], c) => new TableCell({
        width: { size: width, type: WidthType.DXA },
        shading: { type: ShadingType.CLEAR, color: "auto", fill: look.color("band") },
$n74$),
      ('docx', 'scripts/report.js', $o75$
/** Key figures, each `[value, label]`; `[value, label, { finding: true }]` is the one the reader must see first. */
export function figures(look, pairs) {
  const width = Math.floor(look.width / pairs.length);
  const ground = look.language?.figures !== "plain";
  const inset = ground ? twips(5) : 0;
$o75$, $n75$
export function figures(look, pairs) {
  const width = Math.floor(look.width / pairs.length);
  const inset = twips(5);
$n75$),
      ('docx', 'scripts/report.js', $o76$        margins: { top: 60, bottom: 60, left: inset, right: c === row.length - 1 ? inset : 120 },
        ...(tables === "bands" && r % 2 === 1 && !(total && r === last) ? filled(look.color("band")) : {}),
        ...(tables === "head" && r === 0 ? filled(look.tone("headGround")) : {}),
        borders: {
          top: total && r === last ? rule("ink", 6) : r === 0 ? side : none,
          bottom: r === 0 ? (look.language && !look.language.tone.headRule ? none : rule("lineStrong", 6)) : total && r === last ? side : tables === "bands" ? none : rule("line", 4),
          left: side,
          right: side,
$o76$, $n76$        margins: { top: 60, bottom: 60, left: 0, right: c === row.length - 1 ? 0 : 120 },
        borders: {
          top: total && r === last ? rule("ink", 6) : none,
          bottom: r === 0 ? rule("lineStrong", 6) : total && r === last ? none : rule("line", 4),
          left: none,
          right: none,
$n76$),
      ('docx', 'scripts/report.js', $o77$  const last = rows.length - 1;
  const tables = look.language?.tables ?? "lines";
  const filled = (fill) => ({ shading: { type: ShadingType.CLEAR, color: "auto", fill } });
  const side = tables === "grid" ? rule("line", 4) : none;
  const inset = tables === "lines" ? 0 : 100;
$o77$, $n77$  const last = rows.length - 1;
$n77$),
      ('docx', 'scripts/report.js', $o78$    width: page?.width ?? twips(width - 2 * side),
  };
}

/** In the office's own template the table styles keep the template's typeface: only their size, colour and weight are ours to add. */
const templateStyles = (styles) => ({
  ...styles,
  paragraphStyles: styles.paragraphStyles.map(({ run: { font, ...run }, ...style }) => ({ ...style, run: { ...run, ...(/^Table(Head|Total)$/.test(style.id) ? { bold: true } : {}) } })),
});

export function table(look, rows, { widths, numeric = [], total = false }) {
$o78$, $n78$    width: twips(width - 2 * side),
  };
}

export function table(look, rows, { widths, numeric = [], total = false }) {
$n78$),
      ('docx', 'scripts/report.js', $o79$  const stylesPart = template?.file("word/styles.xml");
  let externalStyles;
  if (stylesPart) externalStyles = await stylesPart.async("string");
  const own = language && template?.file("word/document.xml") ? template : null;
  const page = own ? await pageOf(own) : null;
  return {
    design,
    language,
    template: own,
    locale: manifest.locale,
    color: (slot) => design.color[slot].value.slice(1).toUpperCase(),
    halfPoints: (slot) => Math.round(design.type.print[slot].size * 2),
    styles: own ? templateStyles(styles) : styles,
    figureFound: own ? { bold: true } : language ? { font: language.face.headingStrong.name, bold: language.face.headingStrong.bold } : null,
    figure: own ? {} : language ? { font: language.face.heading.name, bold: language.face.heading.bold } : { font: styles.default.title.run.font },
    face: { heading: styles.default.title.run.font, strong: styles.paragraphStyles.find(({ id }) => id === "TableTotal").run.font },
    strong: own ? { bold: true } : language ? { font: language.face.bodyStrong.name, bold: language.face.bodyStrong.bold } : { font: styles.paragraphStyles.find(({ id }) => id === "TableTotal").run.font },
    tone: (part) => (language ? language.tone[part].slice(1).toUpperCase() : design.color[part === "finding" ? "accent" : "ink"].value.slice(1).toUpperCase()),
    externalStyles: own ? undefined : externalStyles,
    fonts: [...faces.values()].filter((face) => face.data),
    page: page?.page ?? {
$o79$, $n79$  const templateStyles = template?.file("word/styles.xml");
  let externalStyles;
  if (templateStyles) externalStyles = await templateStyles.async("string");
  return {
    design,
    locale: manifest.locale,
    color: (slot) => design.color[slot].value.slice(1).toUpperCase(),
    halfPoints: (slot) => Math.round(design.type.print[slot].size * 2),
    styles,
    face: { heading: styles.default.title.run.font, strong: styles.paragraphStyles.find(({ id }) => id === "TableTotal").run.font },
    externalStyles,
    fonts: [...faces.values()].filter((face) => face.data),
    page: {
$n79$),
      ('docx', 'scripts/report.js', $o80$    const bold = language && font.weight >= 600 && manifest.fonts.some((other) => other.office === font.office && other.weight < font.weight);
    face[bold ? (font.style === "italic" ? "boldItalic" : "bold") : font.style === "italic" ? "italic" : "data"] = await readFile(DESIGN + font.file);
$o80$, $n80$    face[font.style === "italic" ? "italic" : "data"] = await readFile(DESIGN + font.file);
$n80$),
      ('docx', 'scripts/report.js', $o81$  const [design, manifest, styles, language] = await Promise.all([json("design.json"), json("manifest.json"), json("build/word-styles.json"), officeLanguage()]);
$o81$, $n81$  const [design, manifest, styles] = await Promise.all([json("design.json"), json("manifest.json"), json("build/word-styles.json")]);
$n81$),
      ('docx', 'scripts/report.js', $o82$  AlignmentType, BorderStyle, Document, Footer, Header, HeadingLevel, HorizontalPositionRelativeFrom, ImageRun, LevelFormat, Packer,
  PageNumber, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, VerticalPositionRelativeFrom, WidthType,
} from "docx";
import { applyTheme, officeLanguage } from "/workspace/skills/document-design/scripts/apply-theme.js";
import { intoTemplate, pageOf } from "/workspace/skills/docx/scripts/template.js";
$o82$, $n82$  AlignmentType, BorderStyle, Document, Footer, HeadingLevel, LevelFormat, Packer, PageNumber,
  Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType,
} from "docx";
import { applyTheme } from "/workspace/skills/document-design/scripts/apply-theme.js";
$n82$),
      ('docx', 'scripts/charts.js', $o83$  await writeFile("/workspace/Project-figures.docx", await wordFile(look, doc));
$o83$, $n83$  await writeFile("/workspace/Project-figures.docx", await applyTheme(await Packer.toBuffer(doc)));
$n83$),
      ('docx', 'scripts/charts.js', $o84$import { Document, HeadingLevel, ImageRun, Paragraph, TextRun } from "docx";
import { toSvg } from "/workspace/skills/document-design/scripts/chart.js";
import { documentStyles, wordDesign, wordFile } from "/workspace/skills/docx/scripts/report.js";
$o84$, $n84$import { Document, HeadingLevel, ImageRun, Packer, Paragraph, TextRun } from "docx";
import { applyTheme } from "/workspace/skills/document-design/scripts/apply-theme.js";
import { toSvg } from "/workspace/skills/document-design/scripts/chart.js";
import { documentStyles, wordDesign } from "/workspace/skills/docx/scripts/report.js";
$n84$),
      ('docx', 'SKILL.md', $o85$marked `embed`, `theme: true` (`false` for the person's or the office's template, which keeps
its own faces and theme), and page 1 was looked at once (`document-design`).
$o85$, $n85$marked `embed`, `theme: true` (`false` for the person's template, which keeps
its own), and page 1 was looked at once (`document-design`).
$n85$),
      ('docx', 'SKILL.md', $o86$- `...pageFrame(look, "Project · Document")` in each section sets header and
  footer. A figure takes `look.figure`, a word with weight `look.strong`, and
  colours by role `look.tone("title" | "figure" | "finding")`.
- Write `await wordFile(look, doc)`: it puts the design system's theme in. Where
  the office has a Word template of its own (`look.template`), it sets the text into
  that: its page, header, footer, pictures and styles stay, met by their name in any
  language of Word, and the choices fill only what it leaves open.
$o86$, $n86$- Write `await applyTheme(await Packer.toBuffer(doc))`, imported from
  `/workspace/skills/document-design/scripts/apply-theme.js`: it replaces
  `word/theme/theme1.xml` with the design system's.
$n86$),
      ('docx', 'SKILL.md', $o87$of colour, face and size. The helpers follow the choices. Where the words ask for more, pass it as an option or build that part yourself; never keep a helper's look against the words.
$o87$, $n87$of colour, face and size.
$n87$),
      ('docx', 'SKILL.md', $o88$| [`scripts/report.js`](scripts/report.js) | a complete document: title, caption, key figures, the finding, table with a total, bullets, footer with page x / y. Exports `wordDesign()`, `documentStyles(look)`, `table(look, rows, { widths, numeric, total })`, `figures(look, [[value, label], …])` (big numbers, on the band or free; `[value, label, { finding: true }]` marks the one that is the finding), `finding(look, label, text)`, `pageFrame(look, text)` (a section's header and footer: logo, text, page number) and `wordFile(look, doc)` (the finished bytes) |
$o88$, $n88$| [`scripts/report.js`](scripts/report.js) | a complete document: title, caption, key figures, the finding, table with a total, bullets, footer with page x / y. Exports `wordDesign()`, `documentStyles(look)`, `table(look, rows, { widths, numeric, total })`, `figures(look, [[value, label], …])` (big numbers on the band) and `finding(look, label, text)` (the accent's one place) |
$n88$),
      ('document-design', 'scripts/apply-theme.js', $o89$  zip.file(part, xml);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

/** The office's choices with their colours, faces and logo, or null for a look that makes none. */
export async function officeLanguage() {
  const text = await readFile(LANGUAGE, "utf8").catch(() => null);
  if (!text) return null;
  const language = JSON.parse(text);
  if (!language.logo) return language;
  const svg = await readFile(`/workspace/design/${language.logo.svg}`);
  const png = language.logo.png ? await readFile(`/workspace/design/${language.logo.png}`) : Buffer.from(PIXEL, "base64");
  return { ...language, logo: { ...language.logo, data: { svg, png, base64: `data:image/png;base64,${Buffer.from(png).toString("base64")}` } } };
}

/** A library here writes the logo as a picture only. Where the office gave none, its drawing goes in beside it, as Office itself saves an SVG. */
export async function drawnLogo(bytes, logo) {
  if (!logo || logo.png) return bytes;
  const zip = await JSZip.loadAsync(bytes);
  const pictures = new Set();
  for (const file of zip.file(/\/media\/[^/]+$/)) if (Buffer.from(await file.async("uint8array")).equals(logo.data.png)) pictures.add(file.name.split("/").pop());
  if (!pictures.size) return bytes;
  const folder = Object.keys(zip.files).find((name) => /\/media\//.test(name)).split("/media/")[0];
  zip.file(`${folder}/media/office-logo.svg`, logo.data.svg);
  for (const rels of zip.file(/_rels\/[^/]+\.rels$/)) {
    const links = await rels.async("string");
    const ids = [...links.matchAll(/<Relationship\b[^>]*>/g)].map(([tag]) => tag).filter((tag) => pictures.has(tag.match(/\bTarget="[^"]*?([^"/]+)"/)?.[1])).map((tag) => tag.match(/\bId="([^"]+)"/)[1]);
    if (!ids.length) continue;
    const part = rels.name.replace("_rels/", "").replace(/\.rels$/, "");
    const xml = await zip.file(part).async("string");
    const blip = new RegExp(`<a:blip\\b([^>]*r:embed="(?:${ids.join("|")})"[^>]*?)(?:/>|>[\\s\\S]*?</a:blip>)`, "g");
    zip.file(part, xml.replace(blip, `<a:blip$1><a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="${SVG_BLIP}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="rIdLogo"/></a:ext></a:extLst></a:blip>`));
    zip.file(rels.name, links.replace("</Relationships>", `<Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/office-logo.svg"/></Relationships>`));
  }
  const types = await zip.file("[Content_Types].xml").async("string");
  if (!/Extension="svg"/i.test(types)) zip.file("[Content_Types].xml", types.replace(/(<Types\b[^>]*>)/, '$1<Default Extension="svg" ContentType="image/svg+xml"/>'));
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
$o89$, $n89$  zip.file(part, xml);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
$n89$),
      ('document-design', 'scripts/apply-theme.js', $o90$const THEME = "/workspace/design/build/office-theme.xml";
const LANGUAGE = "/workspace/design/build/language.json";
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";
const SVG_BLIP = "http://schemas.microsoft.com/office/drawing/2016/SVG/main";
$o90$, $n90$const THEME = "/workspace/design/build/office-theme.xml";
$n90$),
      ('document-design', 'scripts/apply-theme.js', $o91$import { Buffer } from "node:buffer";
import { readdir, readFile, writeFile } from "node:fs/promises";
$o91$, $n91$import { readdir, readFile, writeFile } from "node:fs/promises";
$n91$),
      ('document-design', 'references/charts.md', $o92$  `design.json`, never a value: the one bar that is the
  finding takes `tone.mark` and the others `tone.rest` from
  `build/language.json` (without that file: the accent, and the first series).
$o92$, $n92$  `design.json`, never a value: the accent only on the one bar that is the
  finding.
$n92$),
      ('document-design', 'SKILL.md', $o93$a 3D chart, a coloured word in a title. A logo or a picture the office did not
supply stays out whatever anyone asks.
$o93$, $n93$a 3D chart, a coloured word in a title, a logo the office did not supply.
$n93$),
      ('document-design', 'SKILL.md', $o94$Our defaults, for what the office left open. Each of these makes a file look
generated and gets it redone by hand:
$o94$, $n94$Each of these makes a file look generated and gets it redone by hand:
$n94$),
      ('document-design', 'SKILL.md', $o95$- **The accent marks the finding**, once, beside a word that says what it is;
  used twice, it no longer points anywhere. An office that gives it to its titles
  or key figures uses it there on every page, and its findings stand in ink, bold.
$o95$, $n95$- **The accent appears once, on the finding**, beside a word that says what it
  is; used twice, it no longer points anywhere.
$n95$),
      ('document-design', 'SKILL.md', $o96$| [`scripts/apply-theme.js`](scripts/apply-theme.js) | `applyTheme(bytes)` writes the design system's theme into a finished Word, Excel or PowerPoint file, so Office's own pickers offer its colours and faces |
| | `officeLanguage()` answers the choices with the logo's bytes, or null; `drawnLogo(bytes, logo)` puts an SVG logo into a finished PowerPoint or Excel file |
$o96$, $n96$| [`scripts/apply-theme.js`](scripts/apply-theme.js) | `applyTheme(bytes)` writes the design system's theme into a finished Word, Excel or PowerPoint file, so Office's own pickers offer its colours and faces |
$n96$),
      ('document-design', 'SKILL.md', $o97$them).

**Who decides the look, first to last:**

1. what the person says in this conversation, for this file
2. a template they give
3. the office's own words, in the README
4. its choices, in the README
5. the format skill

A lower line only fills what the higher ones leave open. The floors at the end of
the README hold against all of them: do the nearest thing that keeps the floor, and
say so in one sentence.

The helpers follow the choices. Where the words ask for more, pass it as an option
or build that part yourself; never keep a helper's look against the words.

`build/language.json` holds the choices worked out for the scripts; it is missing
where the office made none, and the README is then the whole rulebook. `tone.finding`
there is the colour of a finding: the accent has one job, so where titles or key
figures have it, a finding is bold and in ink. Text never takes `accent` itself but
`tone.accentText`, which reads on paper; an area takes `accent` as it is.
$o97$, $n97$them). A template or a look the person hands over in the conversation wins over
it.
$n97$)
    ) AS "values" ("skill", "path", "old", "new")
  ) AS "passage";

  SELECT coalesce(array_agg(DISTINCT "skill"), '{}') INTO held
  FROM jsonb_to_recordset(edits) AS "wanted" ("skill" text, "path" text, "old" text, "new" text)
  WHERE "path" LIKE 'scripts/%'
    AND NOT EXISTS (
      SELECT 1 FROM "platform_skill_files" "file"
      JOIN "platform_skills" "holder" ON "holder"."id" = "file"."skill_id"
      WHERE "holder"."name" = "wanted"."skill" AND "file"."path" = "wanted"."path" AND "file"."is_text"
        AND strpos(CASE WHEN strpos("new", "old") > 0 THEN replace(convert_from("content", 'UTF8'), "new", '') ELSE convert_from("content", 'UTF8') END, "old") > 0
    );
  -- document-design keeps what a skill that stays as it is still imports.
  IF cardinality(held) > 0 THEN
    held := held || 'document-design'::text;
  END IF;
  IF cardinality(held) > 0 THEN
    RAISE NOTICE 'skills %: a script was edited here, so none of their files change', array_to_string(held, ', ');
  END IF;

  FOR edit IN
    SELECT "skill", "path", "old", "new"
    FROM jsonb_to_recordset(edits) AS "wanted" ("skill" text, "path" text, "old" text, "new" text, "at" int)
    WHERE "skill" <> ALL(held)
    ORDER BY "at"
  LOOP
    touched := NULL;
    UPDATE "platform_skill_files"
    SET "content" = convert_to(replace(convert_from("content", 'UTF8'), edit."old", edit."new"), 'UTF8')
    WHERE "is_text"
      AND "path" = edit."path"
      AND "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = edit."skill")
      AND strpos(CASE WHEN strpos(edit."new", edit."old") > 0 THEN replace(convert_from("content", 'UTF8'), edit."new", '') ELSE convert_from("content", 'UTF8') END, edit."old") > 0
    RETURNING "skill_id" INTO touched;
    IF touched IS NULL THEN
      RAISE NOTICE 'skill %: % was edited here, one passage stays as it is', edit."skill", edit."path";
      CONTINUE;
    END IF;
    edited := edited || touched;
    IF edit."path" = 'SKILL.md' THEN
      UPDATE "platform_skills" SET "body" = replace("body", rtrim(edit."old", E'\n'), rtrim(edit."new", E'\n')) WHERE "id" = touched;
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
--> statement-breakpoint
DELETE FROM "design_system_files"
WHERE "path" IN ('build/language.json', 'build/logo.png');
--> statement-breakpoint
UPDATE "design_systems"
SET
  "design" = "design" - 'language',
  "readme" = CASE WHEN btrim("readme", E' \t\r\n') = '' THEN 'The colours, faces and sizes in design.json are the rules.' ELSE "readme" END
WHERE "design" ? 'language';
