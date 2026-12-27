const PAPER = { A3: 'a3', A4: 'a4', A5: 'a5', Letter: 'us-letter' }
const CAP_HEIGHT = 0.7
const BINDINGS = [
  ['paper', 'paper'],
  ['ink', 'ink'],
  ['text-color', 'text'],
  ['muted', 'muted'],
  ['faint', 'faint'],
  ['line-color', 'line'],
  ['line-strong', 'lineStrong'],
  ['band', 'band'],
  ['accent', 'accent'],
  ['accent-soft', 'accentSoft'],
]

const rgb = (hex) => `rgb("${hex}")`
const string = (text) => JSON.stringify(text)
const leading = (factor) => `${Math.max(0, Math.round((factor - CAP_HEIGHT) * 100) / 100)}em`
const dictionary = (entries) => `(${entries.map(([key, value]) => `${key}: ${value}`).join(', ')})`

const TABLES = {
  lines: () => '#set table(stroke: (_, y) => (bottom: if y == 0 { 0.75pt + line-strong } else { 0.5pt + line-color }), inset: (x: 0.5em, y: 0.55em))',
  bands: () => '#set table(stroke: (_, y) => (bottom: if y == 0 { 0.75pt + line-strong } else { none }), fill: (_, y) => if calc.odd(y) { band }, inset: (x: 0.5em, y: 0.55em))',
  head: ({ headRule }) => `#set table(stroke: (_, y) => (bottom: if y == 0 { ${headRule ? '0.75pt + line-strong' : 'none'} } else { 0.5pt + line-color }), fill: (_, y) => if y == 0 { accent }, inset: (x: 0.5em, y: 0.55em))`,
  grid: () => '#set table(stroke: (_, y) => (rest: 0.5pt + line-color, bottom: if y == 0 { 0.75pt + line-strong } else { 0.5pt + line-color }), inset: (x: 0.5em, y: 0.55em))',
}

export function typstPreamble(look) {
  const { color, face, print, page, language, tone, logo } = look
  const titleWeight = language.titles === 'strong' ? face.heading.pdf.strong : face.heading.pdf.weight
  const lets = BINDINGS.map(([name, slot]) => `#let ${name} = ${rgb(color[slot])}`)
  return [
    ...lets,
    `#let series = (${color.series.map(rgb).join(', ')},)`,
    `#let font = ${dictionary(['heading', 'body', 'mono'].map((slot) => [slot, string(face[slot].pdf.family)]))}`,
    `#let size = ${dictionary(Object.entries(print).map(([name, style]) => [name, `${style.size}pt`]))}`,
    `#set page(paper: "${PAPER[page.size]}", margin: (top: ${page.top}mm, x: ${page.side}mm, bottom: ${page.bottom}mm), fill: paper)`,
    `#set text(font: font.body, weight: ${face.body.pdf.weight}, size: size.body, fill: text-color)`,
    `#set par(leading: ${leading(print.body.leading)})`,
    `#show heading: set text(font: font.heading, weight: ${titleWeight}, fill: ${tone.title === color.ink ? 'ink' : rgb(tone.title)})`,
    `#show heading: set par(leading: ${leading(print.heading.leading)})`,
    '#show heading: set block(above: 1.8em, below: 0.9em, sticky: true)',
    '#show heading.where(level: 1): set text(size: size.heading)',
    '#show heading.where(level: 2): set text(size: size.subheading)',
    '#show heading.where(level: 3): set text(size: size.body)',
    '#show raw: set text(font: font.mono)',
    TABLES[language.tables](tone),
    `#show table.cell.where(y: 0): set text(font: font.heading, weight: ${face.heading.pdf.strong}, size: size.small, fill: ${tone.headGround ? rgb(tone.headText) : 'muted'})`,
    '#show table: set text(number-type: "lining", number-width: "tabular")',
    ...(logo ? [`#set page(background: place(top + left, dx: ${logo.page.x}mm, dy: ${logo.page.y}mm, image(bytes(${string(logo.svg)}), format: "svg", width: ${logo.page.w}mm)))`] : []),
    '',
  ].join('\n')
}
