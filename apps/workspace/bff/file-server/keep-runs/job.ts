import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { ApiError } from '@/lib/api/errors'
import type { FileServerKeepRun } from '@/lib/db/schema/file-server-keep-runs'
import type { JobSliceResult, KeepRunPayload } from '@/lib/jobs-queue/types'
import { projectShelf } from '@/lib/documents/shelf'
import { asRunRequester } from '@/lib/projects/run-requester'
import { sliceOf } from '@/lib/projects/run-slice'
import type { KeptFile } from '@/lib/file-server/wire'
import { reasonOf } from '../errors'
import { keeperOf } from '../keep-service'
import { findKeepRun, updateKeepRun } from './repository'
import type { KeepItem } from './types'

const AT_ONCE = 4
const SLICE = { most: 40, budgetMs: 6_000 }
const ASK_AGAIN_MS = 15_000
const WAITS_FOR_SERVER_MS = 10 * 60_000

/** The server or its disk is away, which may pass: the run waits for it. */
const AWAY: ReadonlySet<string> = new Set(['server_away', 'folder_unreachable', 'unreachable'])
/** Nothing that follows could be copied either. */
const ENDS_RUN: ReadonlySet<string> = new Set([...AWAY, 'STORAGE_QUOTA_EXCEEDED', 'disconnected', 'no_linked_folder', 'folder_not_shared', 'folder_gone'])

interface Copied {
  settled: { item: KeepItem; file: KeptFile }[]
  untried: KeepItem[]
  problem: string | null
}

async function copySome(session: AuthorizedSession, run: FileServerKeepRun): Promise<Copied> {
  const keep = await keeperOf(session, run.projectId, run.matchesFolders ? undefined : run.folderId, run.fromFolder)
  const slice = sliceOf(run.items.map((item, at) => ({ item, at })), run.cursor, SLICE)
  const became = new Map<number, KeptFile>()
  let problem: string | null = null
  const work = async (): Promise<void> => {
    for (let next = problem === null ? slice.take() : undefined; next !== undefined; next = problem === null ? slice.take() : undefined) {
      const file = await keep(next.item.path, next.item.sameName ?? run.sameName)
      if (file.status === 'failed' && ENDS_RUN.has(file.problem ?? '')) problem = file.problem ?? null
      else became.set(next.at, file)
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, work))
  const settled = [...became].toSorted(([one], [other]) => one - other).map(([at, file]) => ({ item: run.items[at], file }))
  return { settled, untried: run.items.filter((_, at) => at >= run.cursor && !became.has(at)), problem }
}

const refusedOutright = (run: FileServerKeepRun, error: ApiError): Copied => ({ settled: [], untried: run.items.slice(run.cursor), problem: reasonOf(error) })

function stateAfter(run: FileServerKeepRun, { settled, untried, problem }: Copied, now: Date) {
  if (untried.length === 0) return { status: 'copied' as const, problem: null, awaySince: null, finishedAt: now }
  if (problem === null) return { problem: null, awaySince: null }
  const awaySince = settled.length > 0 ? now : (run.awaySince ?? now)
  if (AWAY.has(problem) && now.getTime() - awaySince.getTime() < WAITS_FOR_SERVER_MS) return { problem, awaySince }
  return { status: 'stopped' as const, problem, awaySince: null, finishedAt: now }
}

export async function runKeepServerFilesSlice(session: AuthorizedSession, payload: KeepRunPayload): Promise<JobSliceResult<KeepRunPayload>> {
  const run = await findKeepRun(session.organizationId, payload.runId)
  if (!run || run.status !== 'copying' || run.requestedBy !== session.userId) return { done: true, payload }
  const copied = await asRunRequester(session, [projectShelf(run.projectId)], () => copySome(session, run)).catch((error: unknown) => {
    if (error instanceof ApiError) return refusedOutright(run, error)
    throw error
  })
  const done = copied.settled.map(({ item }) => item)
  const progress = {
    items: [...run.items.slice(0, run.cursor), ...done, ...copied.untried],
    files: [...run.files, ...copied.settled.map(({ file }) => file)],
    cursor: run.cursor + copied.settled.length,
  }
  const state = stateAfter(run, copied, new Date())
  const at = { cursor: run.cursor }
  const saved = await updateKeepRun(session.organizationId, run.id, ['copying'], { ...progress, ...state }, at)
  if (!saved) await updateKeepRun(session.organizationId, run.id, ['stopped'], progress, at)
  if (!saved || saved.status !== 'copying') return { done: true, payload }
  return { done: false, payload, ...(saved.awaySince ? { notBefore: new Date(Date.now() + ASK_AGAIN_MS) } : {}) }
}
