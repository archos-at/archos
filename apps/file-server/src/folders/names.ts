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

/**
 * Folded wording as a pattern over folded text. An umlaut, its two-letter form and its bare letter
 * find each other, but "neue" does not find "neu".
 */
export function foldedPattern(folded: string): string {
  let source = ''
  for (let index = 0; index < folded.length; index += 1) {
    const character = folded[index] as string
    const umlaut = UMLAUTS['aou'.indexOf(character)]
    const twoLetters = umlaut !== undefined && 'aou'.includes(character)
    if (twoLetters && folded[index + 1] === 'e') {
      source += `(?:[${character}${umlaut}]e|${umlaut})`
      index += 1
    } else if (twoLetters) source += `[${character}${umlaut}]`
    else if (UMLAUTS.includes(character)) source += `(?:${character}|${'aou'[UMLAUTS.indexOf(character)]}e?)`
    else source += escaped(character)
  }
  return source
}

/** One spelling for names that differ only in case, accents or two-letter umlauts. */
export const spellingKey = (name: string): string => foldName(name).replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')

const SYSTEM_FOLDERS = new Set([
  '$recycle.bin', 'recycler', 'recycled', 'system volume information', '#recycle', '@recycle', '#snapshot', '.snapshot', '.snapshots', '~snapshot',
  '.zfs', '@eadir', '@recently-snapshot', '.trashes', '.trash', '.spotlight-v100', '.fseventsd', '.temporaryitems', '.documentrevisions-v100',
  '.appledouble', 'network trash folder', 'lost+found', '#recovery', '.recycle', '.sync', '.stfolder', '.stversions', '.syncthing',
])
const SYSTEM_FILES = new Set(['thumbs.db', 'ehthumbs.db', 'desktop.ini', '.ds_store', '.localized', '.apdisk', 'icon\r'])
const TEMPORARY = /^(?:~\$|\._|\.~lock\.|\.smbdelete|\.fuse_hidden|\.nfs[0-9a-f])|^~.*\.tmp$|\.(?:tmp|temp|part|crdownload|dwl2?|laccdb|ldb|lck)$/i

/** What a computer keeps for itself: nobody means it, and it is never answered. */
export const isSystemFolder = (name: string): boolean => SYSTEM_FOLDERS.has(name.toLowerCase()) || /^\.trash-\d+$/i.test(name)
export const isSystemFile = (name: string): boolean => SYSTEM_FILES.has(name.toLowerCase()) || TEMPORARY.test(name)

const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
/** `S-9` before `S-10`, and always the same order for the same names. */
export const byName = (one: string, other: string): number => order.compare(one, other) || (one < other ? -1 : one > other ? 1 : 0)

/** The segments of a path as somebody wrote it, or null when it steps upwards or names nothing. */
export function segmentsOf(written: string): string[] | null {
  const separators = path.sep === '\\' ? /[\\/]+/ : /\/+/
  const segments = written.split(separators).filter((part) => part !== '' && part !== '.')
  return segments.includes('..') || written.includes('\0') ? null : segments
}
