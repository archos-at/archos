import { decodeWindows, type Pages } from './binary.ts'

const HIDDEN = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'object', 'fldinst', 'xmlnstbl', 'filetbl', 'revtbl', 'private'])
const WRITTEN: Record<string, string> = { par: '\n', line: '\n', sect: '\n', page: '\n', row: '\n', cell: '\t', tab: '\t', emdash: '–', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”' }
const TOKEN = /\\([a-z]{1,32})(-?\d{1,10})? ?|\\'([0-9a-f]{2})|\\([^a-z])|([{}])|[\r\n]+|([^\\{}\r\n]+)/gi

interface Group {
  hidden: boolean
  /** How many plain characters stand in for one written as a number. */
  stand: number
}

/** `bytes` as Latin-1: RTF itself is ASCII, everything else is written as codes. */
export function rtfText(rtf: string): string {
  let text = ''
  let group: Group = { hidden: false, stand: 1 }
  const outer: Group[] = []
  let skip = 0
  TOKEN.lastIndex = 0
  for (let token = TOKEN.exec(rtf); token; token = TOKEN.exec(rtf)) {
    const [, word, number, hex, symbol, brace, plain] = token
    if (brace === '{') {
      outer.push(group)
      group = { ...group }
    } else if (brace === '}') {
      group = outer.pop() ?? { hidden: false, stand: 1 }
      skip = 0
    } else if (word !== undefined) {
      if (HIDDEN.has(word)) group.hidden = true
      else if (word === 'bin') TOKEN.lastIndex += Math.max(0, Number(number ?? 0))
      else if (word === 'uc') group.stand = Number(number ?? 1)
      else if (word === 'u' && number !== undefined) {
        if (!group.hidden) text += String.fromCharCode(Number(number) & 0xffff)
        skip = group.stand
      } else if (!group.hidden) text += WRITTEN[word] ?? ''
    } else if (symbol === '*') group.hidden = true
    else if (hex !== undefined) {
      if (skip > 0) skip -= 1
      else if (!group.hidden) text += decodeWindows(Uint8Array.of(Number.parseInt(hex, 16)))
    } else if (symbol !== undefined) {
      if (!group.hidden) text += symbol === '~' ? ' ' : symbol === '_' ? '-' : symbol === '-' ? '\u00ad' : /[\r\n]/.test(symbol) ? '\n' : /[\\{}]/.test(symbol) ? symbol : ''
    } else if (plain !== undefined) {
      const shown = plain.slice(skip)
      skip = Math.max(0, skip - plain.length)
      if (!group.hidden) text += decodeWindows(Buffer.from(shown, 'latin1'))
    }
  }
  return text
}

export const isRtf = (bytes: Buffer): boolean => bytes.subarray(0, 5).toString('latin1') === '{\\rtf'

export function readRtf(bytes: Buffer): Pages {
  const rtf = bytes.toString('latin1')
  const text = rtfText(rtf)
  return [text.trim() === '' && rtf.includes('\\pict') ? null : text]
}
