import { foldCharacter, foldedPattern } from '../folders/names.ts'

/** Pages in one string, with their numbers implied by their order. */
export const PAGE_BREAK = '\f'

/** A word split at the end of a line; "Brand-\nund Schallschutz" is none. The same rule the workspace's own index has. */
const TORN = /(?<=\p{L})[\u00ad-][ \t]*\n[ \t]*(?=\p{Ll})(?!(?:und|oder|bzw|sowie|bis|als)(?!\p{L}))/gu
const SOFT_HYPHENS = /\u00ad/g
// biome-ignore lint/suspicious/noControlCharactersInRegex: characters no text needs
const UNPRINTABLE = /[\u0000-\u0008\u000b\u000e-\u001f\ufffe\uffff]/g

/** One page as it is kept: composed characters, one kind of line end, nothing that would split pages. */
export const cleanPage = (text: string): string =>
  text
    .replace(/\r\n?|\u2028|\u2029|\u0085/g, '\n')
    .replace(/\f/g, '\n')
    .replace(UNPRINTABLE, '')
    .normalize('NFC')
    .toWellFormed()
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+|\n+$/g, '')

/** A page with its torn words whole, as a person reads it. */
export const wholeWords = (page: string): string => page.replace(TORN, '').replace(SOFT_HYPHENS, '')

const LOWER_A = 97
const SPACE = 32

export interface Folded {
  key: string
  /** For every character of the key, where it comes from. */
  from: Uint32Array | null
}

/** What exact search compares: case, accents, soft hyphens, torn words and runs of space are gone. */
export function foldPage(page: string, traced = false): Folded {
  const parts: string[] = []
  let from = traced ? new Uint32Array(page.length + 16) : null
  let length = 0
  let spaced = true
  const add = (folded: string, at: number): void => {
    parts.push(folded)
    if (from) {
      if (length + folded.length > from.length) {
        const larger = new Uint32Array(from.length * 2)
        larger.set(from)
        from = larger
      }
      from.fill(at, length, length + folded.length)
    }
    length += folded.length
  }
  TORN.lastIndex = 0
  let torn = TORN.exec(page)
  let index = 0
  while (index < page.length) {
    if (torn && index === torn.index) {
      index += torn[0].length
      torn = TORN.exec(page)
      continue
    }
    const code = page.charCodeAt(index)
    if (code > SPACE && code < 128) {
      let end = index + 1
      if (!from) {
        const limit = torn ? torn.index : page.length
        for (let next = page.charCodeAt(end); end < limit && next > SPACE && next < 128; next = page.charCodeAt(++end));
      }
      add(end === index + 1 && code >= LOWER_A ? (page[index] as string) : page.slice(index, end).toLowerCase(), index)
      spaced = false
      index = end
      continue
    }
    const character = code >= 0xd800 && code < 0xdc00 ? String.fromCodePoint(page.codePointAt(index) as number) : (page[index] as string)
    const folded = code <= SPACE ? ' ' : foldCharacter(character)
    if (folded !== ' ') {
      if (folded !== '') {
        add(folded, index)
        spaced = false
      }
    } else if (!spaced) {
      add(' ', index)
      spaced = true
    }
    index += character.length
  }
  return { key: parts.join(''), from }
}

const isDigit = (character: string | undefined): boolean => character !== undefined && character >= '0' && character <= '9'
const isLetter = (character: string | undefined): boolean => character !== undefined && /\p{L}/u.test(character)

function spacedPattern(key: string, loose: boolean): string {
  let source = ''
  let wording = ''
  const flush = (): void => {
    source += foldedPattern(wording)
    wording = ''
  }
  for (let index = 0; index < key.length; index += 1) {
    const before = key[index - 1]
    const character = key[index] as string
    const after = key[index + 1]
    if (character === ' ') {
      flush()
      source += isDigit(before) || isDigit(after) ? ' ?' : ' '
    } else if (character === '-' && index > 0) {
      flush()
      source += isLetter(before) && isLetter(after) ? '-? ?' : ' ?- ?'
    } else {
      if (loose && ((isDigit(before) && isLetter(character)) || (isLetter(before) && isDigit(character)))) {
        flush()
        source += ' ?'
      }
      wording += character
    }
  }
  flush()
  return source
}

/**
 * Exact wording as an expression over folded pages. "REI 90" and "REI90" find each other, the
 * latter only as a word of its own, so that "T04" is not found in "Rest 04".
 */
export function exactExpression(wording: string): RegExp | null {
  const { key } = foldPage(wording.normalize('NFC'))
  const wanted = key.trim()
  if (wanted === '') return null
  const strict = spacedPattern(wanted, false)
  const loose = spacedPattern(wanted, true)
  return new RegExp(strict === loose ? strict : `${strict}|(?<![\\p{L}\\p{N}])${loose}(?![\\p{L}\\p{N}])`, 'gu')
}

/** A pattern as people write it for Python or for ripgrep, read by this engine. */
export function regexExpression(pattern: string): RegExp {
  const source = pattern.replace(/^\(\?[aimsuL]+\)/, '').replace(/\(\?P</g, '(?<').replace(/\(\?P=(\w+)\)/g, '\\k<$1>').replace(/\\Z$/, '$').replace(/^\\A/, '^')
  try {
    return new RegExp(source, 'gimu')
  } catch {
    return new RegExp(source, 'gim')
  }
}
