import { bare } from './color.mjs'

const halfPoints = (pt) => Math.round(pt * 2)
const twips = (pt) => Math.round(pt * 20)
const line = (size, leading) => ({ line: twips(size * leading), lineRule: 'atLeast' })

function run(font, size, hex) {
  return { font, size: halfPoints(size), color: bare(hex) }
}

/** Office names a family's Bold file as its Regular one, so only `bold` tells them apart. */
function faceRun(look, { name, bold }, size, hex) {
  return { ...run(name, size, hex), ...(look.spoken && bold ? { bold } : {}) }
}

function titleRun(look, size) {
  const { at, strong } = look.face.heading.named
  return faceRun(look, look.language.titles === 'strong' ? strong : at, size, look.tone.title)
}

function heading(look, step) {
  const { size, leading } = look.print[step]
  return {
    run: { ...titleRun(look, size), bold: titleRun(look, size).bold ?? false },
    paragraph: { spacing: { before: twips(size * 1.6), after: twips(size * 0.6), ...line(size, leading) }, keepNext: true, keepLines: true },
  }
}

function paragraphStyle(id, name, style) {
  return { id, name, basedOn: 'Normal', next: 'Normal', quickFormat: true, ...style }
}

function tableStyles(look) {
  const { body, small } = look.print
  const cell = { spacing: { before: 0, after: 0, ...line(body.size, body.leading) } }
  return [
    paragraphStyle('TableHead', 'Table Head', { run: faceRun(look, look.face.heading.named.strong, small.size, look.tone.headText), paragraph: cell }),
    paragraphStyle('TableText', 'Table Text', { run: run(look.face.body.office, body.size, look.color.text), paragraph: cell }),
    paragraphStyle('TableTotal', 'Table Total', { run: faceRun(look, look.face.heading.named.strong, body.size, look.color.ink), paragraph: cell }),
  ]
}

export function wordStyles(look) {
  const { print, color, face } = look
  const normal = { run: run(face.body.office, print.body.size, color.text), paragraph: { spacing: { after: twips(print.body.size * 0.6), ...line(print.body.size, print.body.leading) } } }
  return {
    default: {
      document: normal,
      title: { run: titleRun(look, print.title.size), paragraph: { ...(look.language.align === 'center' ? { alignment: 'center' } : {}), spacing: { after: twips(print.title.size * 0.5), ...line(print.title.size, print.title.leading) } } },
      heading1: heading(look, 'heading'),
      heading2: heading(look, 'subheading'),
      heading3: heading(look, 'body'),
      caption: { run: { ...run(face.body.office, print.small.size, color.muted), italics: false, bold: false }, paragraph: { spacing: { before: twips(print.small.size * 0.5), after: twips(print.body.size), ...line(print.small.size, print.small.leading) } } },
      hyperlink: { run: { color: bare(color.ink), underline: { type: 'single' } } },
    },
    paragraphStyles: [{ id: 'Normal', name: 'Normal', quickFormat: true, ...normal }, ...tableStyles(look)],
  }
}
