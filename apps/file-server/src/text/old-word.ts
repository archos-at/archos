import { decodeWindows, Locked, type Pages, Unreadable } from './binary.ts'
import type { CompoundFile } from './compound-file.ts'

const WORD = 0xa5ec
const FIRST_WITH_PIECES = 101
const ENCRYPTED = 0x0100
const SECOND_TABLE = 0x0200
const PIECES_AT = 0x01a2
const COMPRESSED = 0x40000000

/** The marks Word 97 to 2003 puts into its text. A field shows its result and hides its code. */
function readable(text: string): string {
  return text
    .replace(/\u0013[^\u0013\u0014\u0015]*(?:\u0014|(?=\u0015))/g, '')
    .replace(/\u0013[^\u0014\u0015]*\u0014?/g, '')
    .replace(/[\u0014\u0015\u0001\u0008\u0002\u0005]/g, '')
    .replace(/\u0007\u0007/g, '\n')
    .replace(/\u0007/g, '\t')
    .replace(/\u001e/g, '-')
    .replace(/\u001f/g, '\u00ad')
    .replace(/[\r\u000b\f]/g, '\n')
}

function pieces(table: Buffer, at: number, length: number): Buffer {
  let position = at
  while (position < at + length) {
    const mark = table[position]
    if (mark === 2) return table.subarray(position + 5, position + 5 + table.readUInt32LE(position + 1))
    if (mark !== 1) break
    position += 3 + table.readUInt16LE(position + 1)
  }
  throw new Unreadable('no text pieces')
}

export function readOldWord(file: CompoundFile): Pages {
  const main = file.stream('WordDocument')
  if (!main || main.length < PIECES_AT + 8 || main.readUInt16LE(0) !== WORD) throw new Unreadable('no Word document')
  if (main.readUInt16LE(2) < FIRST_WITH_PIECES) throw new Unreadable('older than Word 97')
  const flags = main.readUInt16LE(10)
  if (flags & ENCRYPTED) throw new Locked()
  const table = file.stream(flags & SECOND_TABLE ? '1Table' : '0Table')
  if (!table) throw new Unreadable('no table')
  const list = pieces(table, main.readUInt32LE(PIECES_AT), main.readUInt32LE(PIECES_AT + 4))
  const count = Math.floor((list.length - 4) / 12)
  let text = ''
  for (let index = 0; index < count; index += 1) {
    const characters = list.readUInt32LE((index + 1) * 4) - list.readUInt32LE(index * 4)
    const place = list.readUInt32LE((count + 1) * 4 + index * 8 + 2)
    if (place & COMPRESSED) {
      const start = (place & ~COMPRESSED) / 2
      text += decodeWindows(main.subarray(start, start + characters))
    } else text += main.toString('utf16le', place, place + characters * 2)
  }
  const page = readable(text)
  return [page.trim() === '' && file.names().some((name) => name === 'Data' || name.startsWith('ObjectPool/')) ? null : page]
}
