import { decodeWindows, Locked, type Pages, Unreadable } from './binary.ts'
import type { CompoundFile } from './compound-file.ts'
import { lookOf, type NumberLook, numberText, RowText } from './excel.ts'

const RECORD = { password: 0x2f, sheet: 0x85, texts: 0xfc, more: 0x3c, sharedText: 0xfd, text: 0x204, number: 0x203, small: 0x27e, smalls: 0xbd, formula: 0x06, result: 0x207, look: 0xe0, format: 0x41e, from1904: 0x22, start: 0x809, end: 0x0a } as const
const UNICODE_START = 0x0600

interface Record {
  type: number
  body: Buffer
}

function* records(book: Buffer, from = 0): Generator<Record> {
  for (let at = from; at + 4 <= book.length; ) {
    const length = book.readUInt16LE(at + 2)
    yield { type: book.readUInt16LE(at), body: book.subarray(at + 4, at + 4 + length) }
    at += 4 + length
  }
}

/** The list of all texts runs over the borders of its records, in the middle of a text too. */
class SharedTexts {
  readonly #parts: Buffer[]
  #part = 0
  #at = 8

  constructor(parts: Buffer[]) {
    this.#parts = parts
  }

  read(): string[] {
    const count = this.#parts[0]?.readUInt32LE(4) ?? 0
    const texts: string[] = []
    try {
      while (texts.length < count) texts.push(this.#text())
    } catch (error) {
      if (!(error instanceof RangeError)) throw error
    }
    return texts
  }

  #current(): Buffer {
    let part = this.#parts[this.#part]
    while (part && this.#at >= part.length) {
      this.#part += 1
      this.#at = 0
      part = this.#parts[this.#part]
    }
    if (!part) throw new RangeError('the list ends early')
    return part
  }

  #number(bytes: 1 | 2 | 4): number {
    const part = this.#current()
    const value = part.readUIntLE(this.#at, bytes)
    this.#at += bytes
    return value
  }

  #text(): string {
    let left = this.#number(2)
    let flags = this.#number(1)
    const runs = flags & 8 ? this.#number(2) : 0
    const spoken = flags & 4 ? this.#number(4) : 0
    let text = ''
    while (left > 0) {
      const before = this.#part
      const part = this.#current()
      if (this.#part !== before) flags = this.#number(1)
      const wide = flags & 1
      const characters = Math.min(left, Math.floor((part.length - this.#at) / (wide ? 2 : 1)))
      if (characters === 0) throw new RangeError('a text is cut')
      const end = this.#at + characters * (wide ? 2 : 1)
      text += part.toString(wide ? 'utf16le' : 'latin1', this.#at, end)
      this.#at = end
      left -= characters
    }
    for (let skip = runs * 4 + spoken; skip > 0; ) {
      const step = Math.min(skip, this.#current().length - this.#at)
      this.#at += step
      skip -= step
    }
    return text
  }
}

function smallNumber(packed: number): number {
  let value: number
  if (packed & 2) value = packed >> 2
  else {
    const bytes = Buffer.alloc(8)
    bytes.writeInt32LE(packed & ~3, 4)
    value = bytes.readDoubleLE(0)
  }
  return packed & 1 ? value / 100 : value
}

/** A text with its length in front, in one record. */
function shortText(body: Buffer, at: number, unicode: boolean, lengthBytes: 1 | 2): string {
  const length = body.readUIntLE(at, lengthBytes)
  const start = at + lengthBytes
  if (!unicode) return decodeWindows(body.subarray(start, start + length))
  return (body[start] as number) & 1 ? body.toString('utf16le', start + 1, start + 1 + length * 2) : body.toString('latin1', start + 1, start + 1 + length)
}

export function readOldExcel(file: CompoundFile): Pages {
  const book = file.stream('Workbook') ?? file.stream('Book')
  if (!book || book.length < 8) throw new Unreadable('no workbook')
  const unicode = book.readUInt16LE(4) >= UNICODE_START
  const sheets: { name: string; at: number }[] = []
  const formats = new Map<number, string>()
  const lookFormats: number[] = []
  const parts: Buffer[] = []
  let from1904 = false
  let last = 0
  for (const { type, body } of records(book)) {
    if (type === RECORD.password) throw new Locked()
    if (type === RECORD.end) break
    if (type === RECORD.sheet) sheets.push({ at: body.readUInt32LE(0), name: shortText(body, 6, unicode, 1) })
    else if (type === RECORD.texts || (type === RECORD.more && last === RECORD.texts)) parts.push(body)
    else if (type === RECORD.format) formats.set(body.readUInt16LE(0), shortText(body, 2, unicode, unicode ? 2 : 1))
    else if (type === RECORD.look) lookFormats.push(body.readUInt16LE(2))
    else if (type === RECORD.from1904) from1904 = body.readUInt16LE(0) === 1
    if (type !== RECORD.more) last = type
  }
  const shared = new SharedTexts(parts).read()
  const looks = lookFormats.map((format): NumberLook => lookOf(format, formats.get(format)))
  return sheets.map(({ name, at }) => {
    const text = sheetText(book, at, shared, looks, unicode, from1904)
    return text.trim() === '' ? '' : `${name}\n${text}`
  })
}

function sheetText(book: Buffer, at: number, shared: readonly string[], looks: readonly NumberLook[], unicode: boolean, from1904: boolean): string {
  const rows = new Map<number, Map<number, string>>()
  const put = (row: number, column: number, text: string): void => {
    const cells = rows.get(row) ?? new Map<number, string>()
    cells.set(column, text)
    rows.set(row, cells)
  }
  const number = (value: number, look: number): string => numberText(value, looks[look] ?? 'number', from1904)
  let depth = 0
  let formula: [number, number] = [0, 0]
  for (const { type, body } of records(book, at)) {
    if (type === RECORD.start) depth += 1
    else if (type === RECORD.end && --depth <= 0) break
    if (depth !== 1) continue
    if (type === RECORD.result) put(formula[0], formula[1], shortText(body, 0, unicode, 2))
    if (body.length < 6) continue
    const [row, column, look] = [body.readUInt16LE(0), body.readUInt16LE(2), body.readUInt16LE(4)]
    if (type === RECORD.sharedText) put(row, column, shared[body.readUInt32LE(6)] ?? '')
    else if (type === RECORD.text) put(row, column, shortText(body, 6, unicode, 2))
    else if (type === RECORD.number) put(row, column, number(body.readDoubleLE(6), look))
    else if (type === RECORD.small) put(row, column, number(smallNumber(body.readInt32LE(6)), look))
    else if (type === RECORD.smalls) {
      for (let index = 0; 4 + index * 6 + 6 <= body.length - 2; index += 1) put(row, column + index, number(smallNumber(body.readInt32LE(6 + index * 6)), body.readUInt16LE(4 + index * 6)))
    } else if (type === RECORD.formula) {
      formula = [row, column]
      if (body.readUInt16LE(12) !== 0xffff) put(row, column, number(body.readDoubleLE(6), look))
    }
  }
  const line = new RowText()
  return [...rows]
    .sort(([one], [other]) => one - other)
    .map(([, cells]) => {
      for (const [column, text] of [...cells].sort(([one], [other]) => one - other)) line.put(column, text)
      return line.take()
    })
    .join('\n')
}
