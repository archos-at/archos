import { bare } from './color.mjs'

const argb = (hex) => ({ argb: `FF${bare(hex)}` })
const rule = (style, hex) => ({ style, color: argb(hex) })
const filled = (hex) => ({ fill: { type: 'pattern', pattern: 'solid', fgColor: argb(hex) } })

function edges({ color, language, tone }) {
  const side = rule('hair', color.line)
  const [head, total] = [rule('thin', color.lineStrong), rule('thin', color.ink)]
  if (language.tables === 'grid') {
    const closed = { top: side, left: side, bottom: side, right: side }
    return { head: { ...closed, bottom: head }, row: closed, total: { ...closed, top: total } }
  }
  return {
    head: tone.headRule ? { bottom: head } : {},
    row: language.tables === 'bands' ? {} : { bottom: side },
    total: { top: total },
  }
}

export function xlsxStyles(look) {
  const { color, face, print, language, spoken, tone } = look
  const font = (name, size, hex) => ({ name, size, color: argb(hex) })
  const strong = (hex) => ({ ...font(face.heading.officeStrong, print.body.size, hex), ...(spoken && face.heading.named.strong.bold ? { bold: true } : {}) })
  const border = edges(look)
  const inset = language.tables === 'lines' ? {} : { indent: 1 }
  const text = font(face.body.office, print.body.size, color.text)
  return {
    header: {
      font: strong(tone.headGround ? tone.headText : color.ink),
      border: border.head,
      ...(tone.headGround ? filled(tone.headGround) : {}),
      alignment: { horizontal: 'left', vertical: 'bottom', wrapText: true, ...inset },
    },
    cell: { font: text, border: border.row, alignment: { horizontal: 'left', vertical: 'top', wrapText: true, ...inset } },
    number: { font: text, border: border.row, alignment: { horizontal: 'right', vertical: 'top', ...inset } },
    total: { font: strong(color.ink), border: border.total, alignment: { horizontal: 'right', vertical: 'top', ...inset } },
    note: { font: font(face.body.office, print.small.size, color.muted), alignment: { horizontal: 'left', vertical: 'top', wrapText: false } },
    ...(language.tables === 'bands' ? { band: filled(color.band).fill } : {}),
  }
}
