import { Buffer } from 'node:buffer'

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
  const { color, face } = look
  const pairs = [
    ...VARIABLES.map((slot) => [kebab(slot), color[slot]]),
    ...color.series.map((hex, index) => [`series-${index + 1}`, hex]),
    ['font-heading', face.heading.pdf.stack],
    ['font-body', face.body.pdf.stack],
    ['font-mono', face.mono.pdf.stack],
  ]
  return `:root {\n${pairs.map(([name, value]) => `  --${name}: ${value};`).join('\n')}\n}`
}

const type = (style) => `font-size: ${style.size}pt; line-height: ${style.leading};`

function base(look) {
  const { print, page, face } = look
  return `@page { size: ${page.size}; margin: ${page.top}mm ${page.side}mm ${page.bottom}mm; }
* { box-sizing: border-box; }
html { font-family: var(--font-body); font-weight: ${face.body.pdf.weight}; ${type(print.body)} color: var(--text); background: var(--paper); }
body { margin: 0; }
h1, h2, h3 { font-family: var(--font-heading); font-weight: ${face.heading.pdf.weight}; color: var(--ink); margin: 0; text-wrap: balance; break-after: avoid; }
h1 { ${type(print.title)} margin-bottom: 4mm; }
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
img, svg { max-width: 100%; }`
}

export function printCss(look) {
  const faces = look.printFonts.map(fontFace)
  return `${[...faces, root(look), base(look)].join('\n')}\n`
}
