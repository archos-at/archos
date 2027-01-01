import 'server-only'
import { randomUUID } from 'node:crypto'
import { BadRequestError, ConflictError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireFolderWrite } from '@/lib/authz/folder-access'
import { requireProjectAccess } from '@/lib/authz/projects'
import { uploadTypesIn } from '@/lib/documents/upload-type'
import type { FileServerKeepRun } from '@/lib/db/schema/file-server-keep-runs'
import { enqueueJob } from '@/lib/jobs-queue/enqueue'
import { BFF_JOB_PRIORITY, requesterOf, type KeepRunPayload } from '@/lib/jobs-queue/types'
import type { RunPatch } from '@/lib/projects/run-store'
import { uploadExtensionOf } from '@/shared/config/file-upload'
import { browseServer } from '../browse'
import { requireMounted } from '../reach'
import { FILE_SERVER_LIMITS, KEEP_RUN_MAX, type InProject, type KeptFile } from '../wire'
import { failStalledKeepRun, findKeepRun, forgetKeepRun, insertKeepRun, ownKeepRuns, updateKeepRun } from './repository'
import { isKeepRunWorking, KEEP_RUN_LIFECYCLE, mayPass, STOPPED_BY_PERSON, type ContinueKeepRun, type KeepItem, type KeepPlan, type KeepRunView, type StartKeepRun } from './types'

const LEVELS = 20
const PAGES_AT_MOST = 10

interface Listed {
  path: string
  kind: string
  size?: number
  in_project?: InProject
}

interface Below {
  files: Listed[]
  unopened: number
  complete: boolean
}

async function filesBelowFolder(session: AuthorizedSession, projectId: string, folder: string, signal?: AbortSignal): Promise<Below> {
  const files: Listed[] = []
  let unopened = 0
  let offset: number | null = 0
  for (let page = 0; page < PAGES_AT_MOST && offset !== null; page += 1) {
    const answer = await browseServer(session, projectId, { how: 'list', path: folder, depth: LEVELS, limit: FILE_SERVER_LIMITS.rows, offset }, signal)
    files.push(...(answer.entries as Listed[]).filter(({ kind }) => kind === 'file'))
    if (page === 0) unopened = (answer.unopened as string[] | undefined)?.length ?? 0
    offset = (answer.next_offset as number | null | undefined) ?? null
  }
  return { files, unopened, complete: offset === null }
}

const isMissing = ({ in_project: copy }: Listed): boolean => !copy || copy.newer

async function missingOf(session: AuthorizedSession, projectId: string, files: readonly Listed[]): Promise<{ missing: Listed[]; notTaken: Listed[] }> {
  const taken = new Set(await uploadTypesIn(session, projectId))
  const isTaken = ({ path }: Listed): boolean => taken.has(uploadExtensionOf(path) ?? '')
  const lacking = files.filter(isMissing)
  return { missing: lacking.filter(isTaken), notTaken: lacking.filter((file) => !isTaken(file)) }
}

/** What copying a whole folder would bring into the project, before anybody says yes to it. */
export async function keepPlanFor(session: AuthorizedSession, projectId: string, folder: string, signal?: AbortSignal): Promise<KeepPlan> {
  const { files, unopened, complete } = await filesBelowFolder(session, projectId, folder, signal)
  const { missing, notTaken } = await missingOf(session, projectId, files)
  return { files: missing.length, bytes: missing.reduce((sum, { size = 0 }) => sum + size, 0), alreadyThere: files.length - missing.length - notTaken.length, notTaken: notTaken.length, unopened, complete, most: KEEP_RUN_MAX }
}

async function keepItemsAsked(session: AuthorizedSession, projectId: string, { paths, folder }: StartKeepRun): Promise<KeepItem[]> {
  if (paths) return [...new Set(paths)].map((path) => ({ path }))
  const { files, complete } = await filesBelowFolder(session, projectId, folder ?? '')
  const { missing, notTaken } = await missingOf(session, projectId, files)
  if (missing.length > KEEP_RUN_MAX || !complete) {
    throw new UnprocessableError(`This folder holds ${complete ? '' : 'more than '}${missing.length} files that are not in the project. One copy takes at most ${KEEP_RUN_MAX}: name a folder in it.`, { reason: 'too_many', files: missing.length, most: KEEP_RUN_MAX })
  }
  if (missing.length === 0) throw new ConflictError('Every file of this folder that a project takes is in the project already.', { reason: 'nothing_to_copy' })
  return [...missing, ...notTaken].slice(0, KEEP_RUN_MAX).map(({ path }) => ({ path }))
}

const countsOf = (files: readonly KeptFile[]): KeepRunView['counts'] => {
  const counts = { kept: 0, already_there: 0, new_version: 0, name_taken: 0, failed: 0 }
  for (const { status } of files) counts[status] += 1
  return counts
}

export const keepRunView = (run: FileServerKeepRun, after = 0): KeepRunView => ({
  id: run.id,
  status: run.status,
  folder: run.fromFolder,
  ...(run.matchesFolders ? {} : { folderId: run.folderId }),
  total: run.items.length,
  done: run.files.length,
  counts: countsOf(run.files),
  left: run.items.length - run.files.length + run.files.filter(mayPass).length,
  problem: run.problem,
  startedAt: run.createdAt.toISOString(),
  files: run.files.slice(after),
})

const ownerIn = ({ organizationId, userId }: AuthorizedSession, projectId: string) => ({ organizationId, userId, projectId })

async function enqueueKeepRun(session: AuthorizedSession, run: FileServerKeepRun): Promise<void> {
  const payload: KeepRunPayload = { runId: run.id, requester: requesterOf(session) }
  try {
    await enqueueJob({ kind: 'keep_server_files', organizationId: session.organizationId, payload, priority: BFF_JOB_PRIORITY.interactive, jobId: run.jobId ?? undefined })
  } catch (error) {
    await updateKeepRun(session.organizationId, run.id, ['copying'], { status: 'failed', finishedAt: new Date() })
    throw error
  }
}

export async function startKeepRun(session: AuthorizedSession, projectId: string, asked: StartKeepRun): Promise<KeepRunView> {
  await requireMounted(session, projectId)
  await requireFolderWrite(session, projectId, [asked.folderId ?? null])
  const items = await keepItemsAsked(session, projectId, asked)
  const run = await insertKeepRun({
    organizationId: session.organizationId,
    projectId,
    requestedBy: session.userId,
    status: KEEP_RUN_LIFECYCLE.initial,
    fromFolder: asked.folder ?? null,
    matchesFolders: asked.folderId === undefined,
    folderId: asked.folderId ?? null,
    sameName: asked.sameName ?? 'keep_both',
    items,
    jobId: randomUUID(),
  })
  await enqueueKeepRun(session, run)
  return keepRunView(run)
}

async function ownRun(session: AuthorizedSession, projectId: string, runId: string): Promise<FileServerKeepRun> {
  await requireProjectAccess(session, projectId, 'project:view')
  const run = await findKeepRun(session.organizationId, runId)
  if (!run || run.projectId !== projectId || run.requestedBy !== session.userId) throw new NotFoundError('Run not found')
  return run
}

const asItStands = async (run: FileServerKeepRun): Promise<FileServerKeepRun> => (isKeepRunWorking(run) ? ((await failStalledKeepRun(run.organizationId, run.id)) ?? run) : run)

export async function getKeepRun(session: AuthorizedSession, projectId: string, runId: string, after: number): Promise<KeepRunView> {
  return keepRunView(await asItStands(await ownRun(session, projectId, runId)), after)
}

/** The person's own copies in this project that run or ended and were not put away yet, the newest first, without their files. */
export async function listKeepRuns(session: AuthorizedSession, projectId: string): Promise<{ runs: KeepRunView[] }> {
  await requireProjectAccess(session, projectId, 'project:view')
  const runs = await Promise.all((await ownKeepRuns(ownerIn(session, projectId))).map(asItStands))
  return { runs: runs.map((run) => keepRunView(run, run.files.length)) }
}

type Goes = Pick<FileServerKeepRun, 'items' | 'files' | 'cursor'>

function continued({ items, files }: FileServerKeepRun, choices: ContinueKeepRun['choices']): { next: Goes; again: number } {
  const chosen = new Map(choices?.map(({ path, choice }) => [path, choice]))
  const settled: KeepItem[] = []
  const became: KeptFile[] = []
  const again: KeepItem[] = []
  files.forEach((file, at) => {
    const choice = file.status === 'name_taken' ? chosen.get(file.path) : undefined
    if (choice === 'skip') return
    if (choice === 'replace' && file.conflict?.samePlan) again.push({ path: file.path, documentId: file.conflict.existingDocumentId })
    else if (choice) again.push({ path: file.path, sameName: choice })
    else if (!choices && mayPass(file)) again.push(items[at])
    else {
      settled.push(items[at])
      became.push(file)
    }
  })
  const untried = [...again, ...items.slice(files.length)]
  return { next: { items: [...settled, ...untried], files: became, cursor: became.length }, again: untried.length }
}

/** Goes on with the files that were not reached or failed on the way, or with those whose name was taken, as the person chose. */
export async function continueKeepRun(session: AuthorizedSession, projectId: string, runId: string, { choices }: ContinueKeepRun): Promise<KeepRunView> {
  const run = await ownRun(session, projectId, runId)
  const { next, again } = continued(run, choices)
  if (again === 0 && next.items.length === run.items.length) throw new BadRequestError('This copy has nothing left to go on with.', { reason: 'nothing_to_copy' })
  const patch: RunPatch<FileServerKeepRun> = again > 0 ? { ...next, status: 'copying', problem: null, awaySince: null, finishedAt: null, jobId: randomUUID() } : next
  const going = await updateKeepRun(session.organizationId, run.id, KEEP_RUN_LIFECYCLE.sourcesOf('continue'), patch, { cursor: run.cursor })
  if (!going) throw new ConflictError('This copy is still running.', { reason: 'busy' })
  if (again > 0) await enqueueKeepRun(session, going)
  return keepRunView(going)
}

export async function stopKeepRun(session: AuthorizedSession, projectId: string, runId: string): Promise<KeepRunView> {
  const run = await ownRun(session, projectId, runId)
  const stopped = await updateKeepRun(session.organizationId, run.id, KEEP_RUN_LIFECYCLE.sourcesOf('stop'), { status: 'stopped', problem: STOPPED_BY_PERSON, awaySince: null, finishedAt: new Date() })
  return keepRunView(stopped ?? (await ownRun(session, projectId, runId)))
}

export async function forgetRun(session: AuthorizedSession, projectId: string, runId: string): Promise<void> {
  const run = await ownRun(session, projectId, runId)
  if (!(await forgetKeepRun(ownerIn(session, projectId), run.id))) throw new ConflictError('This copy is still running. Stop it first.', { reason: 'busy' })
}
