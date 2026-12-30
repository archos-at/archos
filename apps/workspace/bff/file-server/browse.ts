import 'server-only'
import { randomUUID } from 'node:crypto'
import { ApiError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { recordServerFileAccess } from '@/lib/download-log/service'
import { badQuestion, folderGone, shareAway, unknownPlace } from './errors'
import { askIn, followingFolders } from './follow-folder'
import { withInProject } from './in-project'
import { mergedRows, type Part } from './merged-rows'
import { mountPath, placeOf, type MountPlace } from './mount'
import { browsingOf, pathsAsked, requireFewPaths, toolArguments } from './question'
import { asLogged, linkedFolderOf, requireMounted, requireReachable, type Mounted } from './reach'
import { FILE_SERVER_LIMITS, SERVER_MOUNT, type ToolResult } from './wire'

type Searching = 'list' | 'glob' | 'grep'
type Row = Record<string, unknown>
type Asked = Record<string, unknown>

export type ServerTool = Searching | 'read'
export type ServerQuestion = { how: ServerTool; path?: string; paths?: string[]; [argument: string]: unknown }

const LONGEST_MS = { list: 40_000, glob: 40_000, grep: 50_000, read: 50_000 } as const
const ROWS_WITHOUT_LIMIT = 500

interface Patience {
  signal?: AbortSignal
  withinMs?: number
}

const longestFor = (how: ServerTool, { withinMs = LONGEST_MS[how] }: Patience): number => Math.min(withinMs, LONGEST_MS[how])

const reasonOf = (error: unknown): unknown => (error instanceof ApiError && error.details && typeof error.details === 'object' ? (error.details as Row).reason : undefined)

function aboutTheFolder(error: unknown, { mounted, below }: MountPlace<Mounted>): unknown {
  if (reasonOf(error) === 'unreachable') return shareAway(mounted.server.name, mounted.folder)
  return reasonOf(error) === 'not_found' && below === '' ? folderGone(mounted.server.name, mounted.folder) : error
}

const onMount = ({ name }: Mounted, paths: readonly string[]): string[] => paths.map((path) => mountPath(name, path))
/** Null for a file the server names outside the folder it was asked about: nothing of it is shown. */
function onMountOnly<One extends { path: string }>(mounted: Mounted, row: One): One | null {
  const path = mountPath(mounted.name, row.path)
  const place = placeOf(path, [mounted])
  return place === null || place === 'root' ? null : { ...row, path }
}
const rowsOnMount = <One extends { path: string }>(mounted: Mounted, rows: readonly One[]): One[] => rows.flatMap((row) => onMountOnly(mounted, row) ?? [])
const someOnMount = (mounted: Mounted, some: { count: number; paths: string[] } | undefined) => some && { ...some, paths: onMount(mounted, some.paths) }

function writtenOnMount(mounted: Mounted, how: Searching, result: ToolResult<Searching>): Row {
  const { unopened, without_text, not_read_yet, entries, files, id: _, ...rest } = result as Partial<ToolResult<'list'>> & Partial<ToolResult<'grep'>>
  return {
    ...(how === 'list' ? { entries: rowsOnMount(mounted, (entries ?? []).map(({ id: _id, ...entry }) => entry)) } : { files: rowsOnMount(mounted, files ?? []) }),
    ...rest,
    ...(unopened ? { unopened: onMount(mounted, unopened) } : {}),
    ...(without_text ? { without_text: someOnMount(mounted, without_text) } : {}),
    ...(not_read_yet ? { not_read_yet: someOnMount(mounted, not_read_yet) } : {}),
  }
}

async function searchIn(session: AuthorizedSession, how: Searching, place: MountPlace<Mounted>, asked: Asked, patience: Patience, questionId?: string): Promise<Row> {
  const { mounted, below } = place
  requireReachable(mounted)
  try {
    const { result } = await askIn(session, mounted, { tool: how, arguments: { ...asked, ...(below ? { path: below } : {}) }, timeoutMs: longestFor(how, patience), questionId }, patience.signal)
    return writtenOnMount(mounted, how, result)
  } catch (error) {
    throw aboutTheFolder(error, place)
  }
}

/** The same question to every linked folder. One that cannot answer is named, and fails the others only when none could. */
async function searchEverywhere(session: AuthorizedSession, how: Searching, mounted: readonly Mounted[], asked: Asked, patience: Patience): Promise<Row> {
  const offset = Number(asked.offset ?? 0)
  const limit = Number(asked.limit ?? ROWS_WITHOUT_LIMIT)
  const needed = offset + limit
  if (mounted.length > 1 && needed > FILE_SERVER_LIMITS.rows) throw badQuestion('That is too far down a list over all linked folders. Ask about one of them, by its own `path`.')
  if (mounted.length === 1) return searchIn(session, how, { mounted: mounted[0], below: '' }, asked, patience)
  const questionId = randomUUID()
  const parts = await Promise.all(
    mounted.map(async (one): Promise<Part> => {
      try {
        return { path: mountPath(one.name), answer: await searchIn(session, how, { mounted: one, below: '' }, { ...asked, offset: 0, limit: needed }, patience, questionId) }
      } catch (error) {
        if (error instanceof ApiError) return { path: mountPath(one.name), refused: error }
        throw error
      }
    })
  )
  const refusals = parts.flatMap((part) => ('refused' in part ? [part.refused] : []))
  if (refusals.length === parts.length) throw refusals[0]
  return mergedRows(how === 'list' ? 'entries' : 'files', parts, { offset, limit, newestFirst: asked.sort === 'newest' })
}

const asksForFiles = ({ depth, name_contains, changed_since, sort }: Asked): boolean => Number(depth ?? 1) > 1 || name_contains !== undefined || changed_since !== undefined || sort === 'newest'

async function search(session: AuthorizedSession, how: Searching, mounted: readonly Mounted[], path: string, asked: Asked, patience: Patience): Promise<Row> {
  const place = placeOf(path, mounted)
  if (place === null) throw unknownPlace(path, mounted.map(({ name }) => name))
  if (place !== 'root') return searchIn(session, how, place, asked, patience)
  if (how === 'list' && !asksForFiles(asked)) return { folders: mounted.map((one) => linkedFolderOf(one)), total: mounted.length, complete: true }
  return searchEverywhere(session, how, mounted, asked, patience)
}

interface FileAsked {
  path: string
  place: MountPlace<Mounted>
}

const unreadBecause = (path: string, problem: string, reason: string): Row => ({ path, problem, reason })

async function readTogether(session: AuthorizedSession, files: readonly FileAsked[], asked: Asked, questionId: string, patience: Patience): Promise<(Row | null)[]> {
  const { mounted } = files[0].place
  requireReachable(mounted)
  const { result } = await askIn(session, mounted, { tool: 'read', arguments: { ...asked, paths: files.map(({ place }) => place.below) }, timeoutMs: longestFor('read', patience), questionId }, patience.signal)
  return result.files.map((file) => onMountOnly(mounted, file))
}

async function readFiles(session: AuthorizedSession, mounted: readonly Mounted[], paths: readonly string[], asked: Asked, patience: Patience): Promise<{ files: Row[] }> {
  requireFewPaths(paths)
  const answers = new Map<string, Row>()
  const together = new Map<Mounted, FileAsked[]>()
  for (const path of paths) {
    const place = placeOf(path, mounted)
    if (place === null || place === 'root') answers.set(path, unreadBecause(path, 'not_found', unknownPlace(path, mounted.map(({ name }) => name)).message))
    else if (place.below === '') answers.set(path, unreadBecause(path, 'refused', 'This is a folder: `list` it and read a file in it.'))
    else together.set(place.mounted, [...(together.get(place.mounted) ?? []), { path, place }])
  }
  const groups = [...together.values()]
  const characters = Math.floor(Number(asked.max_characters ?? FILE_SERVER_LIMITS.readCharacters) / Math.max(groups.length, 1))
  const refusals: ApiError[] = []
  const questionId = randomUUID()
  await Promise.all(
    groups.map(async (files) => {
      try {
        const rows = await readTogether(session, files, { ...asked, max_characters: Math.max(characters, 1) }, questionId, patience)
        files.forEach(({ path }, index) => answers.set(path, rows[index] ?? unreadBecause(path, 'unreadable', 'The office’s server said nothing about this file.')))
      } catch (error) {
        if (!(error instanceof ApiError)) throw error
        refusals.push(error)
        for (const { path } of files) answers.set(path, unreadBecause(path, String(reasonOf(error) ?? 'unreadable'), error.message))
      }
    })
  )
  if (refusals.length > 0 && refusals.length === groups.length) throw refusals[0]
  if (groups.length === 0) throw unknownPlace(paths[0], mounted.map(({ name }) => name))
  return { files: paths.map((path) => answers.get(path) ?? {}) }
}

const some = (rows: unknown): boolean => Array.isArray(rows) && rows.length > 0

const quotedIn = (rows: readonly Row[], mounted: readonly Mounted[]) =>
  rows.flatMap(({ path, text, lines }) => {
    const place = some(text) || some(lines) ? placeOf(String(path), mounted) : null
    return place === null || place === 'root' ? [] : [asLogged(place)]
  })

/** One question about a project’s folders on the office’s server. Answers records with `/server/…` paths; a server given less time answers with what it has by then. */
export const browseServer = (session: AuthorizedSession, projectId: string, question: ServerQuestion, signal?: AbortSignal, withinMs?: number): Promise<Row> =>
  followingFolders(() => browse(session, projectId, question, signal, withinMs))

async function browse(session: AuthorizedSession, projectId: string, question: ServerQuestion, signal?: AbortSignal, withinMs?: number): Promise<Row> {
  const patience = { signal, withinMs }
  const mounted = await requireMounted(session, projectId)
  const how = browsingOf(question.how)
  const asked = toolArguments(how, question)
  const paths = pathsAsked(question)
  if (how === 'read') {
    const answer = await readFiles(session, mounted, paths, asked, patience)
    await recordServerFileAccess(session, quotedIn(answer.files, mounted), 'text')
    return { files: await withInProject(session, projectId, mounted, answer.files) }
  }
  if (paths.length > 1) throw badQuestion(`\`${how}\` takes one \`path\`; \`paths\` belongs to \`read\`.`)
  const answer = await search(session, how, mounted, paths[0] ?? SERVER_MOUNT, asked, patience)
  const listed = how === 'list' ? 'entries' : 'files'
  if (!Array.isArray(answer[listed])) return answer
  const rows = answer[listed] as Row[]
  await recordServerFileAccess(session, quotedIn(rows, mounted), 'text')
  return { ...answer, [listed]: await withInProject(session, projectId, mounted, rows) }
}
