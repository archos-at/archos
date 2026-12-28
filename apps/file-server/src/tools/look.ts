import type { Stats } from 'node:fs'
import path from 'node:path'
import { createInDirectory, type Identity, identityOf, inDirectory, readDirectoryInPlace, statInPlace } from '../folders/anchored.ts'
import { BadPattern, namePattern, type NamePattern } from '../folders/glob.ts'
import { foldedPattern, foldName, isSystemFile, isSystemFolder, spellingKey } from '../folders/names.ts'
import { isRepresentablePath, isWindowsDeviceName } from '../folders/path-rules.ts'
import { forwardSlashes, openFolder, openPlace, type Place, rootOf } from '../folders/resolve.ts'
import { walk, type WalkedFile } from '../folders/walk.ts'
import type { Handler } from '../helpers/role.ts'
import type { ExtractorName } from '../text/extract.ts'
import { kindOf } from '../text/kinds.ts'
import { type FoundText, type Search, searchExact, searchPages } from '../text/lines.ts'
import { unpackPages } from '../text/packed.ts'
import { type StoredText, TextsToRead, type Version } from '../text/store.ts'
import { exactExpression, regexExpression } from '../text/wording.ts'
import { ToolError } from './errors.ts'
import { type Input, LIMITS, type Output } from './schemas.ts'

export interface Scope {
  shared: { name: string; path: string }
  /** The way below the shared folder, as asked. */
  below: string
  /** `folder` as asked, for what is said about it. */
  asked: string
}

export interface Located extends Version {
  shown: string
  identity: Identity
  kind: ExtractorName
}

type Tell = (phase: string) => void

const COUNTING_MS = 3_000
/** An answer over the wire ends at 8 MB. */
const MOST_BYTES = 6_500_000
const MOST_MISSING = 20_000

const dateOf = (milliseconds: number): string => new Date(milliseconds).toISOString()
const describe = (shown: string, stats: Stats): { path: string; size: number; modified: string } => ({ path: shown, size: stats.size, modified: dateOf(stats.mtimeMs) })

function begin({ shared, below, asked }: Scope, written: string | undefined): { folder: Place; start: Place } {
  const folder = openFolder(rootOf(shared), below, asked)
  const start = written ? openPlace(folder.real, asked, written) : folder
  return { folder, start }
}

function folderToWalk(scope: Scope, written: string | undefined): { folder: Place; start: Place } {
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

/** Rows from `offset` on, as many as were asked for and fit into one answer. */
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

function statsOf(file: WalkedFile): Stats | null {
  if (file.stats) return file.stats
  try {
    return statInPlace(file.real)
  } catch {
    return null
  }
}

const newestFirst = (one: WalkedFile, other: WalkedFile): number => (other.stats?.mtimeMs ?? 0) - (one.stats?.mtimeMs ?? 0)

/** A date alone means the start of that day where the office is. */
function momentOf(written: string): number {
  const day = /^(\d{4})-(\d\d)-(\d\d)$/.exec(written)
  return day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])).getTime() : Date.parse(written)
}

async function listFiles(scope: Scope, input: Input<'list'>, tell: Tell): Promise<Output<'list'>> {
  const { folder, start } = folderToWalk(scope, input.path)
  const since = input.changed_since === undefined ? null : momentOf(input.changed_since)
  const wanted = input.name_contains === undefined ? null : new RegExp(foldedPattern(foldName(input.name_contains)), 'u')
  const files: WalkedFile[] = []
  const unopened = new Unopened()
  await walk({
    folder: folder.real, start: start.real, shown: start.shown, depth: input.depth, stats: since !== null || input.sort === 'newest',
    onFile: (file) => {
      if (wanted && !wanted.test(foldName(file.name))) return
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

interface Row extends WalkedFile {
  kind: 'folder' | 'file'
  files: number | null
}

async function list({ scope, input }: { scope: Scope; input: Input<'list'> }, tell: Tell): Promise<Output<'list'>> {
  if (input.name_contains !== undefined || input.changed_since !== undefined || input.sort === 'newest') return listFiles(scope, input, tell)
  const { folder, start } = folderToWalk(scope, input.path)
  const rows: Row[] = []
  const above: Row[] = []
  const unopened = new Unopened()
  const countUntil = Date.now() + COUNTING_MS
  const uncounted = (level: number): void => {
    for (const row of above.slice(0, level - 1)) row.files = null
  }
  await walk({
    folder: folder.real, start: start.real, shown: start.shown, depth: Number.POSITIVE_INFINITY, stats: false,
    onFolder: (found) => {
      if (found.level <= input.depth) {
        const row: Row = { ...found, kind: 'folder', files: found.linked ? null : 0 }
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
      for (let index = 0; index < parents; index += 1) {
        const parent = above[index]
        if (parent && parent.files !== null) parent.files += 1
      }
      if (file.level <= input.depth) rows.push({ ...file, kind: 'file', files: null })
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
    const { size, ...told } = describe(row.shown, stats)
    return row.kind === 'file' ? { ...told, size, kind: row.kind } : { ...told, kind: row.kind, ...(row.files === null ? {} : { files: row.files }) }
  })
  return { entries: shown, total: rows.length, complete: next.next_offset === undefined && !unopened.some, ...next, ...unopened.told }
}

function patternOf(written: string): NamePattern {
  try {
    return namePattern(written)
  } catch (error) {
    if (error instanceof BadPattern) throw new ToolError('invalid', error.message)
    throw error
  }
}

/** Relative to where the search starts, not to `folder`. */
const below = (shown: string, start: Place): string => (start.shown === '' ? shown : shown.slice(start.shown.length + 1))

async function glob({ scope, input }: { scope: Scope; input: Input<'glob'> }, tell: Tell): Promise<Output<'glob'>> {
  const pattern = patternOf(input.pattern)
  const { folder, start } = folderToWalk(scope, input.path)
  const files: WalkedFile[] = []
  const unopened = new Unopened()
  await walk({
    folder: folder.real, start: start.real, shown: start.shown, depth: Number.POSITIVE_INFINITY, stats: input.sort === 'newest',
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

function textsAt(file: string): TextsToRead {
  if (texts?.file !== file) {
    texts?.open.close()
    texts = { file, open: new TextsToRead(file) }
  }
  return texts.open
}

const versionOf = (stats: Stats): { size: number; modified: number } => ({ size: stats.size, modified: Math.floor(stats.mtimeMs) })

function isCurrent(known: (StoredText & Version) | undefined, stats: Stats): known is StoredText & Version {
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
  /** Files to read before they can be searched, newest first. */
  missing: Located[]
}

const locatedOf = (file: WalkedFile, stats: Stats, kind: ExtractorName): Located => ({ path: file.real, shown: file.shown, ...versionOf(stats), identity: identityOf(stats), kind })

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
      folder: folder.real, start: start.real, shown: start.shown, depth: Number.POSITIVE_INFINITY, stats: true,
      onFile: (found) => {
        if (kindOf(found.name) && (!pattern || pattern.matches(below(found.shown, start), found.name))) files.push(found)
      },
      onUnopened: (shown) => unopened.add(shown),
      beat: () => tell('walking'),
    })
  } else {
    const name = path.basename(start.shown)
    if (kindOf(name)) files.push({ real: start.real, shown: start.shown, name, level: 1, stats: statInPlace(start.real) })
  }
  const database = textsAt(file)
  // A link leads to a file elsewhere in the folder, so what is known is asked of all of it.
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
    const stats = found.stats as Stats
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
    ...describe(at, stats as Stats), count: found.count, pages: found.pages, ...(input.output_mode === 'content' ? { lines: found.lines } : {}),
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

/** Each of several paths by itself: one that leads nowhere says so and never fails the others. */
function locate({ scope, paths, anyKind }: { scope: Scope; paths: string[]; anyKind: boolean }, tell: Tell): LocatedOrNot[] {
  const folder = openFolder(rootOf(scope.shared), scope.below, scope.asked)
  return paths.map((written) => {
    tell('walking')
    try {
      const { real, shown, directory, identity } = openPlace(folder.real, scope.asked, written)
      if (directory) return { path: shown || '.', problem: 'kind' }
      const version = { size: identity.size, modified: Math.floor(identity.mtimeMs) }
      const kind = kindOf(path.basename(shown)) ?? kindOf(path.basename(real))
      return kind || anyKind ? { path: real, shown, ...version, identity, kind: kind ?? 'plain' } : { path: shown, problem: 'kind', ...version }
    } catch (error) {
      if (error instanceof ToolError && (error.code === 'not_found' || error.code === 'refused')) return { path: written, problem: error.code }
      throw error
    }
  })
}

const FORBIDDEN_IN_NAMES = /[<>:"/\\|?*\u0000-\u001f]/

function checkedName(name: string): string {
  const composed = name.normalize('NFC')
  const wrong =
    FORBIDDEN_IN_NAMES.test(composed) || /[. ]$/.test(composed) || isWindowsDeviceName(composed) || !isRepresentablePath(composed) || isSystemFile(composed) || isSystemFolder(composed) || Buffer.byteLength(composed) > 240
  if (wrong) throw new ToolError('invalid', `A file cannot be called “${name}” on every computer of the office. Leave out < > : " / \\ | ? * and a dot or space at the end.`)
  return composed
}

/** Creates the file from what was already received whole and checked. */
function create({ scope, written, from }: { scope: Scope; written: string; from: string | null }): Output<'save'> | null {
  const folder = openFolder(rootOf(scope.shared), scope.below, scope.asked)
  const slash = forwardSlashes(written).lastIndexOf('/')
  const name = checkedName(written.slice(slash + 1))
  const place = slash > 0 ? openPlace(folder.real, scope.asked, written.slice(0, slash)) : folder
  if (!place.directory) throw new ToolError('not_found', `“${written.slice(0, slash)}” is a file, not a folder.`)
  const taken = inDirectory(place.real, readDirectoryInPlace).find((entry) => spellingKey(entry.name) === spellingKey(name))
  const exists = (): ToolError => new ToolError('exists', `There is already a “${taken?.name ?? name}” in this folder. Nothing was written; save it under another name.`)
  if (taken) throw exists()
  if (from === null) return null
  try {
    const stats = createInDirectory(place.real, name, from)
    return describe(place.shown === '' ? name : `${place.shown}/${name}`, stats)
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException
    if (code === 'EEXIST') throw exists()
    if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') throw new ToolError('refused', 'The program may not write into this folder. The office has to give its account the right to.')
    if (code === 'ENOSPC' || code === 'EDQUOT') throw new ToolError('internal', 'The office’s disk is full. Nothing was saved.')
    throw error
  }
}

/** Whether each shared folder can be read now. `known`: files were read there before, so that an empty folder means a missing disk. */
function state({ shared, known }: { shared: Scope['shared']; known: boolean }): { unreachable: boolean } {
  try {
    const root = rootOf(shared)
    const empty = inDirectory(root, readDirectoryInPlace).length === 0
    return { unreachable: empty && known }
  } catch {
    return { unreachable: true }
  }
}

export interface Scanned {
  files: number
  read: number
  withoutText: number
  missing: Located[]
  waiting: number
  gone: number[]
}

/** Compares a whole shared folder with what is known of it. */
async function scan({ shared, texts: file, most }: { shared: Scope['shared']; texts: string; most: number }, tell: Tell): Promise<Scanned> {
  const root = rootOf(shared)
  const database = textsAt(file)
  const known = database.below(root)
  const seen = new Set<string>()
  const closed: string[] = []
  let missing: Located[] = []
  let [files, read, withoutText, waiting] = [0, 0, 0, 0]
  const newest = (): void => {
    missing.sort((one, other) => other.modified - one.modified)
    missing = missing.slice(0, most)
  }
  await walk({
    folder: root, start: root, shown: '', depth: Number.POSITIVE_INFINITY, stats: true,
    onFile: (found) => {
      const kind = kindOf(found.name)
      if (!kind || seen.has(found.real)) return
      seen.add(found.real)
      files += 1
      const stored = known.get(found.real)
      if (isCurrent(stored, found.stats as Stats)) {
        if (stored.state === 'text' || stored.state === 'empty') read += 1
        else withoutText += 1
        return
      }
      waiting += 1
      missing.push(locatedOf(found, found.stats as Stats, kind))
      if (missing.length > most * 4) newest()
    },
    onUnopened: (_, __, real) => closed.push(real),
    beat: () => tell('walking'),
  })
  newest()
  const hidden = (at: string): boolean => closed.some((place) => at === place || at.startsWith(place + path.sep))
  const emptied = seen.size === 0 && inDirectory(root, readDirectoryInPlace).length === 0
  const gone = emptied ? [] : [...known.values()].filter(({ path: at }) => !seen.has(at) && !hidden(at)).map(({ id }) => id)
  return { files, read, withoutText, waiting, missing, gone }
}

export const handlers: Record<string, Handler> = { list, glob, grep, locate, create, state, scan }
