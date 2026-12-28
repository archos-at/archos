import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import { stripVTControlCharacters } from 'node:util'
import { readIfThere } from '../config/private-file.ts'
import { Problem } from '../config/problem.ts'
import { foldedPattern, foldName } from '../folders/names.ts'
import { trustedDataFolder } from '../install/index.ts'
import { filesOf } from '../link/log.ts'
import { type Looked, lookedSchema, recordPath } from '../link/record.ts'
import { pause } from '../link/waiting.ts'
import { type Command, count, EXIT, moment, options, quiet, say, size, untilStopped, usage, words } from './shell.ts'

const LOOK_AGAIN_MS = 500

/** A name may hold a line break or turn the direction of what follows, and then a line would say what never happened. */
const plainly = (written: string): string => written.replace(/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu, (sign) => `<U+${sign.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}>`)

/** One line per file that left or arrived, and one per look. */
function linesOf({ at, did, bytes, found, ...told }: Looked): string[] {
  const [place, below, wording] = [told.place, told.below, told.wording].map((written) => plainly(written ?? '')) as [string, string, string]
  const files = (told.files ?? []).map(plainly)
  const line = (verb: keyof typeof words.did, ...rest: (string | undefined)[]): string => [moment(at), words.did[verb].padEnd(words.didWidth), ...rest.filter(Boolean)].join('  ')
  const ofFile = (verb: 'read' | 'quoted' | 'sent' | 'saved', file: string, ...rest: string[]): string => {
    const name = file.lastIndexOf('/') + 1
    return `${quiet(`${moment(at)}  `)}${words.did[verb].padEnd(words.didWidth)}  ${quiet(file.slice(0, name))}${[file.slice(name), ...rest].join('  ')}`
  }
  if (did === 'sent' || did === 'saved') return [ofFile(did, place, ...(bytes === undefined ? [] : [size(bytes)]))]
  const each = (verb: 'read' | 'quoted'): string[] => files.map((file) => ofFile(verb, `${place}/${file}`))
  if (did === 'read') return each('read')
  if (did === 'listed') return [quiet(line('listed', place))]
  return [quiet(line('searched', below ? `${place}/${below}` : place, words.wording(wording), found === undefined ? undefined : words.found(count(found)))), ...each('quoted')]
}

function shown(written: string, fits: (line: string) => boolean): string[] {
  return written.split('\n').flatMap((line) => {
    try {
      return linesOf(lookedSchema.parse(JSON.parse(line)))
    } catch {
      return []
    }
  }).filter(fits)
}

function readable(path: string): string {
  try {
    return readIfThere(path) ?? ''
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EACCES') throw new Problem('closed', { path })
    throw error
  }
}

function newest(path: string, most: number, fits: (line: string) => boolean): string[] {
  const lines: string[] = []
  for (const file of filesOf(path).reverse()) {
    if (lines.length >= most) break
    lines.unshift(...shown(readable(file), fits))
  }
  return lines.slice(-most)
}

/** What was appended after `from`; a log that turned over begins again. */
function appended(path: string, from: number): { written: string; until: number } {
  let file: number
  try {
    file = openSync(path, 'r')
  } catch {
    return { written: '', until: 0 }
  }
  try {
    const { size } = fstatSync(file)
    const start = size < from ? 0 : from
    const part = Buffer.alloc(size - start)
    readSync(file, part, 0, part.length, start)
    const whole = part.subarray(0, part.lastIndexOf('\n') + 1)
    return { written: whole.toString('utf8'), until: start + whole.length }
  } finally {
    closeSync(file)
  }
}

export const log: Command = async (args) => {
  const { values, positionals } = options(args, { follow: { type: 'boolean', short: 'f' }, lines: { type: 'string', short: 'n', default: '50' } }, 1)
  const most = Number(values.lines)
  if (!Number.isInteger(most) || most < 0) throw usage(words.missing('-n NUMBER'))
  const [wanted] = positionals
  // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- letters only, each escaped, typed by whoever sits at this server
  const pattern = wanted === undefined ? null : new RegExp(foldedPattern(foldName(wanted)), 'u')
  const fits = (line: string): boolean => pattern === null || pattern.test(foldName(stripVTControlCharacters(line)))
  const path = recordPath(await trustedDataFolder())
  let { until } = appended(path, 0)
  const lines = newest(path, most, fits)
  if (lines.length > 0) say(lines.join('\n'))
  else if (!values.follow) say(wanted === undefined ? words.nothingLooked : words.nothingLookedOf(wanted))
  const stopped = values.follow ? untilStopped() : AbortSignal.abort()
  while (!stopped.aborted) {
    await pause(LOOK_AGAIN_MS, stopped)
    const more = appended(path, until)
    until = more.until
    const news = shown(more.written, fits)
    if (news.length > 0) say(news.join('\n'))
  }
  return EXIT.fine
}
