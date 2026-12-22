import { bare } from './color.mjs'

const argb = (hex) => ({ argb: `FF${bare(hex)}` })
const rule = (style, hex) => ({ style, color: argb(hex) })

export function xlsxStyles(look) {
  const { color, face, print, language } = look
  const font = (name, size, hex) => ({ name, size, color: argb(hex) })
  const side = rule('hair', color.line)
  const sides = language.tables === 'grid' ? { left: side, right: side } : {}
  const hairline = language.tables === 'bands' ? {} : { bottom: side, ...sides }
  const text = font(face.body.office, print.body.size, color.text)
  return {
    header: {
      font: font(face.heading.officeStrong, print.body.size, color.ink),
      border: { bottom: rule('thin', color.lineStrong), ...sides },
      alignment: { horizontal: 'left', vertical: 'bottom', wrapText: true },
    },
    cell: { font: text, border: hairline, alignment: { horizontal: 'left', vertical: 'top', wrapText: true } },
    number: { font: text, border: hairline, alignment: { horizontal: 'right', vertical: 'top' } },
    total: {
      font: font(face.heading.officeStrong, print.body.size, color.ink),
      border: { top: rule('thin', color.ink), ...sides },
      alignment: { horizontal: 'right', vertical: 'top' },
    },
    note: { font: font(face.body.office, print.small.size, color.muted), alignment: { horizontal: 'left', vertical: 'top', wrapText: false } },
  }
}
