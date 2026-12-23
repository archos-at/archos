import { contrast } from '@/shared/document-design/compiler/color.mjs'
import type { OoxmlEntries } from '@/lib/documents/ooxml-check'
import { attribute, decoder, elements, first, hexOf, isColoured, text } from './office-xml'
import { say, type Reading } from './reading'

const PAPER = '#ffffff'
const VISIBLE = 1.05
const FURNITURE_CHARS = 160

const drawn = (borders: string | undefined, edge: string): boolean => {
  const style = attribute(first(borders, edge)?.attributes, 'val')
  return style !== undefined && style !== 'nil' && style !== 'none'
}

function fillOf(xml: string | undefined): string | null {
  const fill = hexOf(attribute(first(xml, 'shd')?.attributes, 'fill'))
  return fill && contrast(fill, PAPER) >= VISIBLE ? fill : null
}

const cellFill = (row: string): string | null => {
  const fills = elements(row, 'tc').map((cell) => fillOf(first(cell.body, 'tcPr')?.body))
  return fills.length > 0 && fills.every((fill) => fill !== null) ? fills[0] : null
}

interface TableLook {
  readonly head: string | null
  readonly banded: boolean
  readonly closed: boolean
}

function tableStyle(styles: string | null, id: string | undefined): { borders: string | undefined; head: string | null; banded: boolean } {
  const style = id && styles ? elements(styles, 'style').find((held) => attribute(held.attributes, 'styleId') === id) : undefined
  const parts = style ? elements(style.body, 'tblStylePr') : []
  const part = (name: string) => fillOf(parts.find((held) => attribute(held.attributes, 'type') === name)?.body)
  return { borders: first(style?.body, 'tblBorders')?.body, head: part('firstRow'), banded: (part('band1Horz') ?? part('band2Horz')) !== null }
}

function lookOf(table: string, styles: string | null): TableLook | null {
  const rows = elements(table, 'tr').map((row) => row.body)
  if (rows.length < 3 || elements(rows[0], 'tc').length < 2) return null
  const properties = first(table, 'tblPr')?.body
  const named = tableStyle(styles, attribute(first(properties, 'tblStyle')?.attributes, 'val'))
  const borders = first(properties, 'tblBorders')?.body ?? named.borders
  const fills = rows.map(cellFill)
  const body = fills.slice(1)
  const cells = first(first(elements(rows[1], 'tc')[0]?.body, 'tcPr')?.body, 'tcBorders')?.body
  return {
    head: fills[0] !== null && fills[0] !== body[0] ? fills[0] : body.every((fill) => fill === null) ? named.head : null,
    banded: named.banded || (body.some((fill) => fill !== null) && body.some((fill) => fill === null)),
    closed: drawn(borders, 'insideV') || (drawn(cells, 'left') && drawn(cells, 'right')),
  }
}

/** How the office rules its tables, read off the first one that holds data: three rows and two columns at least. */
export function readWordTables(reading: Reading, entries: OoxmlEntries): void {
  const xml = text(entries, 'word/document.xml')
  if (!xml) return
  const styles = text(entries, 'word/styles.xml')
  const look = elements(xml, 'tbl')
    .map((table) => lookOf(table.body, styles))
    .find((found) => found !== null)
  if (!look) return
  const where = 'word/document.xml › its first table'
  if (look.head && isColoured(look.head)) say(reading, 'color.accent', look.head, `${where} › head row`)
  const accent = reading.slots.get('color.accent')?.value
  const own = look.head !== null && look.head === accent
  say(reading, 'language.tables', own ? 'head' : look.closed ? 'grid' : look.banded ? 'bands' : 'lines', where)
  if (look.head && !own) {
    reading.notes.push(`${reading.file} fills the head row of its tables with ${look.head}. The choice \`tables: head\` fills it with the accent; take it if that is the office's colour, or say the colour in the words.`)
  }
}

const written = (xml: string): string =>
  elements(xml, 'p')
    .map((paragraph) => elements(paragraph.body, 't').map((run) => run.body).join(''))
    .filter((line) => line.trim() !== '')
    .join(' · ')
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[name] ?? '')
    .trim()

/** What the letterhead prints on every page: seen, and kept only by the template or by words. */
export function readWordFurniture(reading: Reading, entries: OoxmlEntries): void {
  for (const edge of ['header', 'footer'] as const) {
    const lines = Object.keys(entries)
      .filter((name) => new RegExp(`^word/${edge}\\d*\\.xml$`, 'i').test(name))
      .map((name) => written(decoder.decode(entries[name])))
      .filter((line) => line !== '')
    if (lines.length === 0) continue
    const line = [...new Set(lines)].join(' / ')
    reading.notes.push(`${reading.file} prints in its ${edge}: “${line.length > FURNITURE_CHARS ? `${line.slice(0, FURNITURE_CHARS)}…` : line}”. Its Word template keeps that; other files need it in the words.`)
  }
}
