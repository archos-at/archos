import type { Pages } from './binary.ts'
import { readXml, relationsOf, relationsPath } from './xml.ts'
import type { Archive } from './zip.ts'

const BUILT_IN_DATES = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58])
const BUILT_IN_TIMES = new Set([18, 19, 20, 21, 45, 46, 47])
const DAY_MS = 86_400_000
/** Day 0 of a workbook, with the 29 February 1900 that never was. */
const EPOCH_1900 = Date.UTC(1899, 11, 30)
const EPOCH_1904 = Date.UTC(1904, 0, 1)

export type NumberLook = 'number' | 'date' | 'time'

export function lookOf(format: number, code: string | undefined): NumberLook {
  if (code === undefined) return BUILT_IN_DATES.has(format) ? 'date' : BUILT_IN_TIMES.has(format) ? 'time' : 'number'
  const bare = code.replace(/"[^"]*"|\\.|\[(?!h+\]|m+\]|s+\])[^\]]*\]|_.|\*./gi, '').toLowerCase()
  if (/[yd]|jj|tt|mmm/.test(bare)) return 'date'
  return /[hs]/.test(bare) ? 'time' : 'number'
}

export function numberText(value: number, look: NumberLook, from1904 = false): string {
  if (look === 'number' || !Number.isFinite(value) || value < 0 || value > 2_958_466) return String(Number(value.toPrecision(15)))
  const moment = new Date(Math.round(((from1904 ? EPOCH_1904 : EPOCH_1900) + value * DAY_MS) / 1000) * 1000).toISOString()
  if (look === 'time' && value < 1) return moment.slice(11, 19).replace(/:00$/, '')
  return value % 1 === 0 ? moment.slice(0, 10) : `${moment.slice(0, 10)} ${moment.slice(11, 16)}`
}

const WIDEST_GAP = 30

/** One row as text, with a tab for every column, so that what stands under each other stays so. */
export class RowText {
  #text = ''
  #column = 0

  put(column: number, text: string): void {
    if (text === '') return
    const gap = column - this.#column
    this.#text += (gap > WIDEST_GAP ? '\t' : '\t'.repeat(Math.max(0, gap))) + text.replace(/\s*\n\s*/g, ' ')
    this.#column = Math.max(this.#column, column)
  }

  take(): string {
    const text = this.#text
    this.#text = ''
    this.#column = 0
    return text
  }
}

const columnOf = (reference: string): number => {
  let column = 0
  for (const letter of /^[A-Z]+/.exec(reference)?.[0] ?? '') column = column * 26 + letter.charCodeAt(0) - 64
  return column - 1
}

function sharedTexts(xml: string | null): string[] {
  const texts: string[] = []
  let text = ''
  let wanted = false
  let spoken = false
  readXml(xml ?? '', {
    open(name) {
      if (name === 't') wanted = !spoken
      else if (name === 'rPh') spoken = true
    },
    close(name) {
      if (name === 't') wanted = false
      else if (name === 'rPh') spoken = false
      else if (name === 'si') {
        texts.push(text)
        text = ''
      }
    },
    text(part) {
      if (wanted) text += part
    },
  })
  return texts
}

function looks(xml: string | null): NumberLook[] {
  const codes = new Map<number, string>()
  const found: NumberLook[] = []
  let inside = false
  readXml(xml ?? '', {
    open(name, attribute, empty) {
      if (name === 'numFmt') codes.set(Number(attribute('numFmtId')), attribute('formatCode') ?? '')
      else if (name === 'cellXfs') inside = !empty
      else if (name === 'xf' && inside) {
        const format = Number(attribute('numFmtId') ?? 0)
        found.push(lookOf(format, codes.get(format)))
      }
    },
    close(name) {
      if (name === 'cellXfs') inside = false
    },
  })
  return found
}

function sheetText(xml: string, shared: readonly string[], styles: readonly NumberLook[], from1904: boolean): string {
  const lines: string[] = []
  const row = new RowText()
  let column = -1
  let type = ''
  let style = 0
  let value = ''
  let wanted = false
  readXml(xml, {
    open(name, attribute) {
      if (name === 'c') {
        const reference = attribute('r')
        column = reference === null ? column + 1 : columnOf(reference)
        type = attribute('t') ?? 'n'
        style = Number(attribute('s') ?? 0)
        value = ''
      } else if (name === 'v' || name === 't') wanted = true
    },
    close(name) {
      if (name === 'v' || name === 't') wanted = false
      else if (name === 'c') {
        if (type === 's') row.put(column, shared[Number(value)] ?? '')
        else if (type === 'b') row.put(column, value === '1' ? 'TRUE' : 'FALSE')
        else if (type === 'n' && value !== '') row.put(column, numberText(Number(value), styles[style] ?? 'number', from1904))
        else row.put(column, value)
      } else if (name === 'row') {
        lines.push(row.take())
        column = -1
      }
    },
    text(part) {
      if (wanted) value += part
    },
  })
  return lines.join('\n')
}

/** A page for every sheet, its name in the first line. */
export async function readExcel(archive: Archive): Promise<Pages> {
  const book = [...relationsOf(await archive.text('_rels/.rels'), '').values()].find(({ type }) => type === 'officeDocument')?.target ?? 'xl/workbook.xml'
  const relations = relationsOf(await archive.text(relationsPath(book)), book)
  const partOf = (type: string): string => [...relations.values()].find((relation) => relation.type === type)?.target ?? ''
  const shared = sharedTexts(await archive.text(partOf('sharedStrings')))
  const styles = looks(await archive.text(partOf('styles')))
  const sheets: { name: string; part: string }[] = []
  let from1904 = false
  readXml((await archive.text(book)) ?? '', {
    open(name, attribute) {
      if (name === 'sheet') sheets.push({ name: attribute('name') ?? '', part: relations.get(attribute('id') ?? '')?.target ?? '' })
      else if (name === 'workbookPr') from1904 = /^(?:1|true)$/.test(attribute('date1904') ?? '')
    },
  })
  const pages: Pages = []
  for (const { name, part } of sheets) {
    const text = sheetText((await archive.text(part)) ?? '', shared, styles, from1904)
    pages.push(text.trim() === '' ? '' : `${name}\n${text}`)
  }
  return pages
}
