import { Buffer } from 'node:buffer'
import { ROUND_CORNER_MM } from './language.mjs'

const FORMATS = { ttf: ['font/ttf', 'truetype'], otf: ['font/otf', 'opentype'] }
const VARIABLES = ['paper', 'ink', 'text', 'muted', 'faint', 'line', 'lineStrong', 'band', 'accent', 'accentSoft']

const kebab = (name) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)

function fontFace(font) {
  const [mime, format] = FORMATS[font.path.split('.').pop().toLowerCase()]
  return `@font-face {
  font-family: "${font.family}";
  src: url(data:${mime};base64,${Buffer.from(font.bytes).toString('base64')}) format("${format}");
  font-weight: ${font.weight};
  font-style: ${font.style};
}`
}

function root(look) {
  const { color, face, language, spoken, tone } = look
  const pairs = [
    ...VARIABLES.map((slot) => [kebab(slot), color[slot]]),
    ...color.series.map((hex, index) => [`series-${index + 1}`, hex]),
    ...(spoken
      ? [
          ['accent-text', tone.accentText],
          ['title', tone.title],
          ['figure', tone.figure],
          ['finding', tone.finding],
          ['mark', tone.mark],
          ['rest', tone.rest],
          ['corner', language.corners === 'round' ? `${ROUND_CORNER_MM}mm` : '0'],
        ]
      : []),
    ['font-heading', face.heading.pdf.stack],
    ['font-body', face.body.pdf.stack],
    ['font-mono', face.mono.pdf.stack],
  ]
  return `:root {\n${pairs.map(([name, value]) => `  --${name}: ${value};`).join('\n')}\n}`
}

const type = (style) => `font-size: ${style.size}pt; line-height: ${style.leading};`

const TABLES = {
  lines: () => '',
  head: (tone) => `
th, td, th:last-child, td:last-child { padding-left: 2mm; padding-right: 2mm; }
th { background: ${tone.headGround}; color: ${tone.headText};${tone.headRule ? '' : ' border-bottom: none;'} padding-top: 1.5mm; }`,
  bands: () => `
td { border-bottom: none; }
th, td, th:last-child, td:last-child { padding-left: 2mm; padding-right: 2mm; }
tbody tr:nth-child(odd) td { background: var(--band); }`,
  grid: () => `
th, td, th:last-child, td:last-child, tfoot td { border: 0.5pt solid var(--line); padding-left: 2mm; padding-right: 2mm; }
th, th:last-child { padding-top: 1.5mm; border-bottom: 0.75pt solid var(--line-strong); }
tfoot td, tfoot td:last-child { border-top: 0.75pt solid var(--ink); }`,
}

function base(look) {
  const { print, page, face, language, spoken, tone } = look
  const titleWeight = language.titles === 'strong' ? face.heading.pdf.strong : face.heading.pdf.weight
  return `@page { size: ${page.size}; margin: ${page.top}mm ${page.side}mm ${page.bottom}mm; }
* { box-sizing: border-box; }
html { font-family: var(--font-body); font-weight: ${face.body.pdf.weight}; ${type(print.body)} color: var(--text); background: var(--paper); }
body { margin: 0; }
h1, h2, h3 { font-family: var(--font-heading); font-weight: ${titleWeight}; color: var(--${spoken ? 'title' : 'ink'}); margin: 0; text-wrap: balance; break-after: avoid; }
h1 { ${type(print.title)} margin-bottom: 4mm; ${language.align === 'center' ? 'text-align: center; ' : ''}}
h2 { ${type(print.heading)} margin: 9mm 0 3mm; }
h3 { ${type(print.subheading)} margin: 6mm 0 2mm; }
p { margin: 0 0 3mm; }
ul, ol { margin: 0 0 3mm; padding-left: 5mm; }
a { color: inherit; }
code, pre, kbd, samp { font-family: var(--font-mono); font-size: 0.9em; }
small, caption, figcaption { ${type(print.small)} color: var(--muted); }
table { width: 100%; border-collapse: collapse; margin: 2mm 0 5mm; font-variant-numeric: tabular-nums; }
caption { caption-side: bottom; text-align: left; padding-top: 1.5mm; }
th { text-align: left; vertical-align: bottom; font-family: var(--font-heading); font-weight: ${face.heading.pdf.strong}; ${type(print.small)} color: var(--muted); border-bottom: 0.75pt solid var(--line-strong); padding: 0 3mm 1.5mm 0; }
td { vertical-align: top; border-bottom: 0.5pt solid var(--line); padding: 1.6mm 3mm 1.6mm 0; }
th:last-child, td:last-child { padding-right: 0; }
tr { break-inside: avoid; }
tfoot td { font-weight: ${face.heading.pdf.strong}; color: var(--ink); border-top: 0.75pt solid var(--ink); border-bottom: none; }
figure { margin: 4mm 0 6mm; break-inside: avoid; }
img, svg { max-width: 100%; }${TABLES[language.tables](tone)}`
}

export function printCss(look) {
  const faces = look.printFonts.map(fontFace)
  return `${[...faces, root(look), base(look)].join('\n')}\n`
}
