import path from 'node:path'

const NOT_DECOMPOSED: Record<string, string> = { ß: 'ss', ø: 'o', æ: 'ae', œ: 'oe', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i' }
const UMLAUTS = 'äöü'
const DASHES = /[\u2010-\u2015\u2212]/
const SPACES = /\s/
const INVISIBLE = /[\u00ad\u200b-\u200d\u2060\ufeff]/
const known = new Map<string, string>()

function foldedCharacter(character: string): string {
  if (INVISIBLE.test(character)) return ''
  if (DASHES.test(character)) return '-'
  if (SPACES.test(character)) return ' '
  if (/[\u2018\u2019\u201a]/.test(character)) return "'"
  if (/[\u201c-\u201e\u00ab\u00bb]/.test(character)) return '"'
  const lower = character.toLowerCase().normalize('NFC')
  if (UMLAUTS.includes(lower)) return lower
  const plain = NOT_DECOMPOSED[lower] ?? lower.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  return NOT_DECOMPOSED[plain] ?? plain
}

/** Lower case, without accents; an umlaut stays one, so that its two-letter form can be told from two letters. */
export function foldCharacter(character: string): string {
  let folded = known.get(character)
  if (folded === undefined) {
    folded = foldedCharacter(character)
    known.set(character, folded)
  }
  return folded
}

const ASCII = /^[\x00-\x7f]*$/

export function foldName(name: string): string {
  if (ASCII.test(name)) return name.toLowerCase()
  let folded = ''
  for (const character of name.normalize('NFC')) folded += foldCharacter(character)
  return folded
}

const escaped = (character: string): string => character.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')

/** Folded wording letter by letter, each with everything that is taken for it: "tuer" finds "tür" and "tur", but "neue" does not find "neu". */
export function lettersOf(folded: string): string[][] {
  const letters: string[][] = []
  for (let index = 0; index < folded.length; index += 1) {
    const character = String.fromCodePoint(folded.codePointAt(index) as number)
    index += character.length - 1
    const bare = 'aou'.indexOf(character)
    const umlaut = UMLAUTS.indexOf(character)
    if (bare >= 0 && folded[index + 1] === 'e') {
      letters.push([`${character}e`, `${UMLAUTS[bare]}e`, UMLAUTS[bare] as string])
      index += 1
    } else if (bare >= 0) letters.push([character, UMLAUTS[bare] as string])
    else if (umlaut >= 0) letters.push([character, `${'aou'[umlaut]}e`, 'aou'[umlaut] as string])
    else letters.push([character])
  }
  return letters
}

export const letterPattern = (forms: readonly string[]): string => (forms.length === 1 ? escaped(forms[0] as string) : `(?:${forms.map(escaped).join('|')})`)

export const foldedPattern = (folded: string): string => lettersOf(folded).map(letterPattern).join('')

export const spellingKey = (name: string): string => foldName(name).replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')

const SYSTEM_FOLDERS = new Set([
  '$recycle.bin', 'recycler', 'recycled', 'system volume information', '#recycle', '@recycle', '#snapshot', '.snapshot', '.snapshots', '~snapshot',
  '.zfs', '@eadir', '@recently-snapshot', '.trashes', '.trash', '.spotlight-v100', '.fseventsd', '.temporaryitems', '.documentrevisions-v100',
  '.appledouble', 'network trash folder', 'lost+found', '#recovery', '.recycle', '.sync', '.stfolder', '.stversions', '.syncthing',
])
const SYSTEM_FILES = new Set(['thumbs.db', 'ehthumbs.db', 'desktop.ini', '.ds_store', '.localized', '.apdisk', 'icon\r'])
const TEMPORARY = /^(?:~\$|\._|\.~lock\.|\.smbdelete|\.fuse_hidden|\.nfs[0-9a-f])|^~.*\.tmp$|\.(?:tmp|temp|part|crdownload|dwl2?|laccdb|ldb|lck)$/i

export const isSystemFolder = (name: string): boolean => SYSTEM_FOLDERS.has(name.toLowerCase()) || /^\.trash-\d+$/i.test(name)
export const isSystemFile = (name: string): boolean => SYSTEM_FILES.has(name.toLowerCase()) || TEMPORARY.test(name)

const hiddenKey = (name: string): string => spellingKey(name).trim()

export type Hides = (name: string) => boolean

export function hider(hidden: readonly string[]): Hides {
  const keys = new Set(hidden.map(hiddenKey))
  return keys.size === 0 ? () => false : (name) => keys.has(hiddenKey(name))
}

/** Whether a path leads through or to a name the office keeps to itself. */
export const hides = (hidden: readonly string[], written: string): boolean => written.split(path.sep === '\\' ? /[\\/]/ : '/').some(hider(hidden))

const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
export const byName = (one: string, other: string): number => order.compare(one, other) || (one < other ? -1 : one > other ? 1 : 0)

export function segmentsOf(written: string): string[] | null {
  const separators = path.sep === '\\' ? /[\\/]+/ : /\/+/
  const segments = written.split(separators).filter((part) => part !== '' && part !== '.')
  return segments.includes('..') || written.includes('\0') ? null : segments
}
