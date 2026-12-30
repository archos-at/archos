import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createInDirectory, folderIdOf, type Identity, identityOf, inDirectory, readDirectoryInPlace, statInPlace } from '../folders/anchored.ts'
import { BadPattern, namePattern, type NamePattern } from '../folders/glob.ts'
import { foldedPattern, foldName, type Hides, isSystemFile, isSystemFolder, spellingKey } from '../folders/names.ts'
import { isRepresentablePath, isWindowsDeviceName } from '../folders/path-rules.ts'
import { forwardSlashes, openFolder, type OpenFolder, openPlace, type Place, rootOf, type Scope } from '../folders/resolve.ts'
import { walk, type WalkedFile } from '../folders/walk.ts'
import type { Handler } from '../helpers/role.ts'
import type { ExtractorName } from '../text/extract.ts'
import { kindOf } from '../text/kinds.ts'
import { type FoundText, type Search, searchExact, searchPages } from '../text/lines.ts'
import { packText, unpackPages, unpackText } from '../text/packed.ts'
import { type FolderDate, type StoredText, TextsToRead, type Version } from '../text/store.ts'
import { exactExpression, regexExpression } from '../text/wording.ts'
import { ToolError } from './errors.ts'
import { type Input, LIMITS, type Output } from './schemas.ts'

export interface Located extends Version {
  shown: string
  identity: Identity
  kind: ExtractorName
}

type Tell = (phase: string) => void

const COUNTING_MS = 250
const MOST_BYTES = 6_500_000
export const MOST_MISSING = 20_000

const EARLIEST = Date.parse('0000-01-01T00:00:00.000Z')
const LATEST = Date.parse('9999-12-31T23:59:59.999Z')

/** When a file was changed. A damaged entry or a careless copying tool can name a moment that no calendar has. */
export const changedAt = ({ mtimeMs }: Pick<Identity, 'mtimeMs'>): number => Math.floor(Math.min(Math.max(mtimeMs, EARLIEST), LATEST))
const describe = (shown: string, identity: Identity): { path: string; size: number; modified: string } => ({ path: shown, size: identity.size, modified: new Date(changedAt(identity)).toISOString() })

function begin(scope: Scope, written: string | undefined): { folder: OpenFolder; start: Place } {
  const folder = openFolder(scope)
  const start = written ? openPlace(folder, scope.asked, written) : folder
  return { folder, start }
}

function folderToWalk(scope: Scope, written: string | undefined): { folder: OpenFolder; start: Place } {
  const places = begin(scope, written)
  if (!places.start.directory) throw new ToolError('not_found', `“${written}” is a file, not a folder.`)
  return places
}

class Unopened {
  readonly #names: string[] = []

  add(shown: string): void {
    if (this.#names.length < LIMITS.unopened) this.#names.push(shown === '' ? '.' : shown)
  }

  get some(): boolean {
    return this.#names.length > 0
  }

  get told(): { unopened?: string[] } {
    return this.some ? { unopened: this.#names } : {}
  }
}

function pageOf<Row, Told>(rows: readonly Row[], offset: number, limit: number, told: (row: Row) => Told | null): { shown: Told[]; next: { next_offset?: number } } {
  const shown: Told[] = []
  let bytes = 0
  let index = offset
  for (; index < rows.length && index < offset + limit && bytes < MOST_BYTES; index += 1) {
    const row = told(rows[index] as Row)
    if (row === null) continue
    bytes += Buffer.byteLength(JSON.stringify(row))
    shown.push(row)
  }
  return { shown, next: index < rows.length ? { next_offset: index } : {} }
}

function statsOf(file: WalkedFile): Identity | null {
  if (file.stats) return file.stats
  try {
    return identityOf(statInPlace(file.real))
  } catch {
    return null
  }
}

const newestFirst = (one: WalkedFile, other: WalkedFile): number => (other.stats?.mtimeMs ?? 0) - (one.stats?.mtimeMs ?? 0)

function momentOf(written: string): number {
  const day = /^(\d{4})-(\d\d)-(\d\d)$/.exec(written)
  return day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])).getTime() : Date.parse(written)
}

async function listFiles(scope: Scope, input: Input<'list'>, tell: Tell): Promise<Output<'list'>> {
  const { folder, start } = folderToWalk(scope, input.path)
  const since = input.changed_since === undefined ? null : momentOf(input.changed_since)
  // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- letters only, each escaped, tried on one file name
  const words = foldName(input.name_contains ?? '').split(' ').filter(Boolean).map((word) => new RegExp(foldedPattern(word), 'u'))
  const files: WalkedFile[] = []
  const unopened = new Unopened()
  await walk({
    folder, start: start.real, shown: start.shown, depth: input.depth, stats: since !== null || input.sort === 'newest',
    onFile: (file) => {
      const name = words.length > 0 ? foldName(file.name) : ''
      if (!words.every((word) => word.test(name))) return
      if (since !== null && (file.stats?.mtimeMs ?? 0) < since) return
      files.push(file)
    },
    onUnopened: (shown) => unopened.add(shown),
    beat: () => tell('walking'),
  })
  if (input.sort === 'newest') files.sort(newestFirst)
  const { shown, next } = pageOf(files, input.offset, input.limit, (file) => {
    const stats = statsOf(file)
    return stats && { ...describe(file.shown, stats), kind: 'file' as const }
  })
  return { entries: shown, total: files.length, complete: next.next_offset === undefined && !unopened.some, ...next, ...unopened.told }
}

async function findFolder(scope: Scope, input: Input<'list'>, tell: Tell): Promise<Output<'list'>> {
  const { folder, start } = folderToWalk(scope, input.path)
  const unopened = new Unopened()
  let found: WalkedFile | null = null
  await walk({
    folder, start: start.real, shown: start.shown, depth: input.depth, stats: false,
    onFolder: (one) => {
      if (found === null && !one.linked && folderIdOf(one.real) === input.id) found = one
      return found === null
    },
    onUnopened: (shown) => unopened.add(shown),
    beat: () => tell('walking'),
  })
  const at = found as WalkedFile | null
  const stats = at && statsOf(at)
  const entries = at && stats ? [{ path: at.shown, modified: describe(at.shown, stats).modified, kind: 'folder' as const, id: input.id }] : []
  return { entries, total: entries.length, complete: entries.length > 0 || !unopened.some, ...unopened.told }
}

const idIn = (real: string, asked: boolean | undefined): { id?: string } => {
  const id = asked ? folderIdOf(real) : null
  return id === null ? {} : { id }
}

interface Row extends WalkedFile {
  kind: 'folder' | 'file'
  files: number | null
  /** When the newest file below was changed, among those that were looked at. */
  newest: number
  allDated: boolean
  linked: boolean
}

const AHEAD_MS = 24 * 60 * 60_000

/** 0 for a date that is still to come: no work was done then, and it would keep its folder at the top. */
const workedOn = (identity: Identity | null, now: number): number => (identity && identity.mtimeMs <= now + AHEAD_MS ? changedAt(identity) : 0)

/** A folder’s own date only moves with the names directly in it. The work is in the files below, and their newest date counts. */
function folderDate({ real, files, newest, allDated }: Row, own: Identity, texts: TextsToRead): number {
  if (files !== null && allDated) return newest || changedAt(own)
  const before = texts.newestBelow(real)
  return before === null ? changedAt(own) : Math.max(before, newest)
}

async function list({ scope, input, texts: file }: { scope: Scope; input: Input<'list'>; texts: string }, tell: Tell): Promise<Output<'list'>> {
  if (input.id !== undefined) return findFolder(scope, input, tell)
  if (input.name_contains !== undefined || input.changed_since !== undefined || input.sort === 'newest') return listFiles(scope, input, tell)
  const { folder, start } = folderToWalk(scope, input.path)
  const rows: Row[] = []
  const above: Row[] = []
  const unopened = new Unopened()
  const now = Date.now()
  const countUntil = now + COUNTING_MS
  const uncounted = (level: number): void => {
    for (const row of above.slice(0, level - 1)) row.files = null
  }
  await walk({
    folder, start: start.real, shown: start.shown, depth: Number.POSITIVE_INFINITY, stats: false,
    onFolder: (found) => {
      if (found.level <= input.depth) {
        const row: Row = { ...found, kind: 'folder', files: found.linked ? null : 0, newest: 0, allDated: true }
        rows.push(row)
        if (!found.linked) {
          above.length = found.level - 1
          above.push(row)
        }
      }
      if (found.level < input.depth || Date.now() < countUntil) return true
      uncounted(Math.min(found.level, input.depth) + 1)
      return false
    },
    onFile: (file) => {
      const parents = Math.min(file.level - 1, input.depth)
      const dated = parents > 0 && (file.stats !== null || Date.now() < countUntil)
      const at = dated ? workedOn(statsOf(file), now) : 0
      for (const parent of above.slice(0, parents)) {
        if (parent.files !== null) parent.files += 1
        parent.newest = Math.max(parent.newest, at)
        parent.allDated &&= dated
      }
      if (file.level <= input.depth) rows.push({ ...file, kind: 'file', files: null, newest: 0, allDated: true, linked: false })
    },
    onUnopened: (shown, level) => {
      uncounted(Math.min(level, input.depth + 1))
      if (level <= input.depth + 1) unopened.add(shown)
    },
    beat: () => tell('walking'),
  })
  const { shown, next } = pageOf(rows, input.offset, input.limit, (row) => {
    const stats = statsOf(row)
    if (!stats) return null
    const { size, ...told } = describe(row.shown, row.kind === 'folder' && !row.linked ? { ...stats, mtimeMs: folderDate(row, stats, textsAt(file)) } : stats)
    return row.kind === 'file' ? { ...told, size, kind: row.kind } : { ...told, kind: row.kind, ...(row.files === null ? {} : { files: row.files }), ...(row.linked ? {} : idIn(row.real, input.with_ids)) }
  })
  return { entries: shown, ...idIn(start.real, input.with_ids), total: rows.length, complete: next.next_offset === undefined && !unopened.some, ...next, ...unopened.told }
}

function patternOf(written: string): NamePattern {
  try {
    return namePattern(written)
  } catch (error) {
    if (error instanceof BadPattern) throw new ToolError('invalid', error.message)
    throw error
  }
}

const below = (shown: string, start: Place): string => (start.shown === '' ? shown : shown.slice(start.shown.length + 1))

async function glob({ scope, input }: { scope: Scope; input: Input<'glob'> }, tell: Tell): Promise<Output<'glob'>> {
  const pattern = patternOf(input.pattern)
  const { folder, start } = folderToWalk(scope, input.path)
  const files: WalkedFile[] = []
  const unopened = new Unopened()
  await walk({
    folder, start: start.real, shown: start.shown, depth: Number.POSITIVE_INFINITY, stats: input.sort === 'newest', onFolder: pattern.leadsInto,
    onFile: (file) => {
      if (pattern.matches(below(file.shown, start), file.name)) files.push(file)
    },
    onUnopened: (shown) => unopened.add(shown),
    beat: () => tell('walking'),
  })
  if (input.sort === 'newest') files.sort(newestFirst)
  const { shown, next } = pageOf(files, input.offset, input.limit, (file) => {
    const stats = statsOf(file)
    return stats && describe(file.shown, stats)
  })
  return { files: shown, total: files.length, complete: next.next_offset === undefined && !unopened.some, ...next, ...unopened.told }
}

let texts: { file: string; open: TextsToRead } | null = null

export function textsAt(file: string): TextsToRead {
  if (texts?.file !== file) {
    texts?.open.close()
    texts = { file, open: new TextsToRead(file) }
  }
  return texts.open
}

const versionOf = (identity: Identity): { size: number; modified: number } => ({ size: identity.size, modified: changedAt(identity) })

export function isCurrent(known: (StoredText & Version) | undefined, stats: Identity): known is StoredText & Version {
  const { size, modified } = versionOf(stats)
  return known !== undefined && known.size === size && known.modified === modified && (known.againAt === null || known.againAt > Date.now())
}

function searchOf(input: Input<'grep'>): Search {
  const lines = input.output_mode === 'content' ? (input.max_count ?? LIMITS.linesOfAFile) : 0
  if (input.mode === 'exact') {
    const expression = exactExpression(input.pattern)
    if (!expression) throw new ToolError('invalid', 'The pattern holds nothing to search for.')
    return { expression, mode: 'exact', context: input.context, lines }
  }
  try {
    return { expression: regexExpression(input.pattern), mode: 'regex', context: input.context, lines }
  } catch (error) {
    throw new ToolError('invalid', `The regular expression cannot be read: ${(error as Error).message}`)
  }
}

function searchText(database: TextsToRead, id: number, search: Search): FoundText | null {
  if (search.mode === 'regex') {
    const original = database.original(id)
    return original && searchPages(unpackPages(original), search)
  }
  const key = database.key(id)
  return key && searchExact(unpackPages(key), () => unpackPages(database.original(id) ?? new Uint8Array()), search)
}

class Named {
  count = 0
  readonly paths: string[] = []

  add(shown: string): void {
    this.count += 1
    if (this.paths.length < LIMITS.named) this.paths.push(shown)
  }

  get told(): { count: number; paths: string[] } {
    return { count: this.count, paths: this.paths }
  }
}

export interface Searched {
  answer: Output<'grep'>
  missing: Located[]
}

export const locatedOf = (file: WalkedFile, identity: Identity, kind: ExtractorName): Located => ({ path: file.real, shown: file.shown, ...versionOf(identity), identity, kind })

interface GrepTask {
  scope: Scope
  input: Input<'grep'>
  texts: string
}

const YIELD_EVERY_MS = 200

async function grep({ scope, input, texts: file }: GrepTask, tell: Tell): Promise<Searched> {
  const search = searchOf(input)
  const pattern = input.glob === undefined ? null : patternOf(input.glob)
  const { folder, start } = begin(scope, input.path)
  const files: WalkedFile[] = []
  const unopened = new Unopened()
  if (start.directory) {
    await walk({
      folder, start: start.real, shown: start.shown, depth: Number.POSITIVE_INFINITY, stats: true, onFolder: pattern?.leadsInto,
      onFile: (found) => {
        if (kindOf(found.name) && (!pattern || pattern.matches(below(found.shown, start), found.name))) files.push(found)
      },
      onUnopened: (shown) => unopened.add(shown),
      beat: () => tell('walking'),
    })
  } else {
    const name = path.basename(start.shown)
    if (kindOf(name)) files.push({ real: start.real, shown: start.shown, name, level: 1, stats: start.identity })
  }
  const database = textsAt(file)
  const known = database.below(files.every(({ real }) => real.startsWith(start.real)) && start.directory ? start.real : folder.real)
  const missing: Located[] = []
  const withoutText = new Named()
  const partly = new Named()
  const hits: { file: WalkedFile; found: FoundText }[] = []
  let searched = 0
  let bytes = 0
  let told = performance.now()
  tell('searching')
  for (const found of files) {
    const stats = found.stats as Identity
    const stored = known.get(found.real)
    if (!isCurrent(stored, stats)) {
      missing.push(locatedOf(found, stats, kindOf(found.name) as ExtractorName))
      continue
    }
    if (stored.state !== 'text' && stored.state !== 'empty') {
      withoutText.add(found.shown)
      continue
    }
    searched += 1
    if (stored.gaps.length > 0) partly.add(found.shown)
    if (stored.state === 'empty') continue
    const wanted = hits.length >= input.offset && hits.length < input.offset + input.limit && bytes < MOST_BYTES
    const text = searchText(database, stored.id, wanted ? search : { ...search, lines: 0 })
    if (text && text.count > 0) {
      for (const line of text.lines) bytes += line.text.length
      hits.push({ file: found, found: text })
    }
    if (performance.now() - told > YIELD_EVERY_MS) {
      tell('searching')
      told = performance.now()
    }
  }
  const { shown, next } = pageOf(hits, input.offset, input.limit, ({ file: { shown: at, stats }, found }) => ({
    ...describe(at, stats as Identity), count: found.count, pages: found.pages, ...(input.output_mode === 'content' ? { lines: found.lines } : {}),
  }))
  missing.sort((one, other) => other.modified - one.modified)
  const notRead = new Named()
  for (const { shown: at } of missing) notRead.add(at)
  return {
    answer: {
      files: shown,
      total: hits.length,
      complete: next.next_offset === undefined && !unopened.some && missing.length === 0,
      ...next,
      searched,
      without_text: withoutText.told,
      ...(partly.count > 0 ? { partly_read: partly.told } : {}),
      not_read_yet: notRead.told,
      ...unopened.told,
    },
    missing: missing.slice(0, MOST_MISSING),
  }
}

export type LocatedOrNot = { path: string; problem: 'not_found' | 'refused' | 'kind'; size?: number; modified?: number } | Located

function locate({ scope, paths, anyKind }: { scope: Scope; paths: string[]; anyKind: boolean }, tell: Tell): LocatedOrNot[] {
  const folder = openFolder(scope)
  return paths.map((written) => {
    tell('walking')
    try {
      const { real, shown, directory, identity } = openPlace(folder, scope.asked, written)
      if (directory) return { path: shown || '.', problem: 'kind' }
      const version = versionOf(identity)
      const kind = kindOf(path.basename(shown)) ?? kindOf(path.basename(real))
      return kind || anyKind ? { path: real, shown, ...version, identity, kind: kind ?? 'plain' } : { path: shown, problem: 'kind', ...version }
    } catch (error) {
      if (error instanceof ToolError && (error.code === 'not_found' || error.code === 'refused')) return { path: written, problem: error.code }
      throw error
    }
  })
}

const FORBIDDEN_IN_NAMES = /[<>:"/\\|?*\u0000-\u001f]/

function checkedName(name: string, hides: Hides): string {
  const composed = name.normalize('NFC')
  const wrong =
    FORBIDDEN_IN_NAMES.test(composed) || /[. ]$/.test(composed) || isWindowsDeviceName(composed) || !isRepresentablePath(composed) || isSystemFile(composed) || isSystemFolder(composed) || hides(composed) || Buffer.byteLength(composed) > 240
  if (wrong) throw new ToolError('invalid', `A file cannot be called “${name}” on every computer of the office. Leave out < > : " / \\ | ? * and a dot or space at the end.`)
  return composed
}

interface Draft {
  directory: string
  draft: string
}

export const draftNoteOf = (from: string): string => `${from}.draft`

/** Where a file is being written is noted before it begins, so that what an interruption leaves there is found again. */
function createNoted(directory: string, name: string, from: string): Identity {
  const note = draftNoteOf(from)
  const draft = `~being-saved-${path.basename(from)}.tmp`
  writeFileSync(note, JSON.stringify({ directory, draft } satisfies Draft), { flag: 'wx', mode: 0o600, flush: true })
  try {
    return identityOf(createInDirectory(directory, { name, draft, from }))
  } finally {
    if (!existsSync(path.join(directory, draft))) rmSync(note)
  }
}

function clearDraft({ note }: { note: string }): void {
  let left: Draft | null = null
  try {
    left = JSON.parse(readFileSync(note, 'utf8')) as Draft
  } catch {
  }
  if (left) inDirectory(left.directory, (at) => rmSync(at(left.draft), { force: true }))
  rmSync(note, { force: true })
}

function create({ scope, written, from }: { scope: Scope; written: string; from: string | null }): Output<'save'> | null {
  const folder = openFolder(scope)
  const slash = forwardSlashes(written).lastIndexOf('/')
  const name = checkedName(written.slice(slash + 1), folder.hides)
  const place = slash > 0 ? openPlace(folder, scope.asked, written.slice(0, slash)) : folder
  if (!place.directory) throw new ToolError('not_found', `“${written.slice(0, slash)}” is a file, not a folder.`)
  const taken = inDirectory(place.real, readDirectoryInPlace).find((entry) => spellingKey(entry.name) === spellingKey(name))
  const exists = (): ToolError => new ToolError('exists', `There is already a “${taken?.name ?? name}” in this folder. Nothing was written; save it under another name.`)
  if (taken) throw exists()
  if (from === null) return null
  try {
    return describe(place.shown === '' ? name : `${place.shown}/${name}`, createNoted(place.real, name, from))
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException
    if (code === 'EEXIST') throw exists()
    if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') throw new ToolError('refused', 'The program may not write into this folder. The office has to give its account the right to.')
    if (code === 'ENOSPC' || code === 'EDQUOT') throw new ToolError('internal', 'The office’s disk is full. Nothing was saved.')
    throw error
  }
}

/** Whether each shared folder can be read now, and where an empty one really lies: the texts read there before tell an empty folder from a missing disk. */
function state({ shared }: { shared: Scope['shared'] }): { unreachable: boolean; emptyAt: string | null } {
  try {
    const root = rootOf(shared)
    return { unreachable: false, emptyAt: inDirectory(root, readDirectoryInPlace).length === 0 ? root : null }
  } catch {
    return { unreachable: true, emptyAt: null }
  }
}

export interface Scanned {
  files: number
  read: number
  withoutText: number
  waiting: number
  missing: Uint8Array[]
  gone: number[]
  dates: Uint8Array
  root: string
}

const PACKED_TOGETHER = 1000
const DATED_LEVELS = 5

export const unpackDates = (packed: Uint8Array): FolderDate[] => JSON.parse(unpackText(packed)) as FolderDate[]

export const unpackLocated = (packed: Uint8Array): Located[] => JSON.parse(unpackText(packed)) as Located[]

async function scan({ shared, texts: file }: { shared: Scope['shared']; texts: string }, tell: Tell): Promise<Scanned> {
  const folder = openFolder({ shared, below: '', asked: shared.name })
  const root = folder.real
  const known = textsAt(file).below(root)
  const seen = new Set<string>()
  const closed: string[] = []
  const missing: Located[] = []
  let [files, read, withoutText] = [0, 0, 0]
  const newest = new Map<string, number>()
  const now = Date.now()
  const date = ({ shown, stats }: WalkedFile): void => {
    const at = workedOn(stats, now)
    let folderAt = root
    for (const step of shown.split('/').slice(0, -1).slice(0, DATED_LEVELS)) {
      folderAt = path.join(folderAt, step)
      if (at > (newest.get(folderAt) ?? 0)) newest.set(folderAt, at)
    }
  }
  await walk({
    folder, start: root, shown: '', depth: Number.POSITIVE_INFINITY, stats: true,
    onFile: (found) => {
      date(found)
      const kind = kindOf(found.name)
      if (!kind || seen.has(found.real)) return
      seen.add(found.real)
      files += 1
      const stored = known.get(found.real)
      if (isCurrent(stored, found.stats as Identity)) {
        if (stored.state === 'text' || stored.state === 'empty') read += 1
        else withoutText += 1
      } else missing.push(locatedOf(found, found.stats as Identity, kind))
    },
    onUnopened: (_, __, real) => closed.push(real),
    beat: () => tell('walking'),
  })
  missing.sort((one, other) => other.modified - one.modified)
  const packed: Uint8Array[] = []
  for (let from = 0; from < missing.length; from += PACKED_TOGETHER) packed.push(packText(JSON.stringify(missing.slice(from, from + PACKED_TOGETHER))))
  const outOfSight = (at: string): boolean => closed.some((place) => at === place || at.startsWith(place + path.sep))
  const emptied = seen.size === 0 && inDirectory(root, readDirectoryInPlace).length === 0
  const gone = emptied ? [] : [...known.values()].filter(({ path: at }) => !seen.has(at) && !outOfSight(at)).map(({ id }) => id)
  return { files, read, withoutText, waiting: missing.length, missing: packed, gone, dates: packText(JSON.stringify([...newest])), root }
}

export const handlers: Record<string, Handler> = { list, glob, grep, locate, create, clearDraft, state, scan }
