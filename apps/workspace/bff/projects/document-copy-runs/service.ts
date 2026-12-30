import 'server-only'
import { randomUUID } from 'node:crypto'
import { getTranslations } from '@/i18n/server'
import { filesCopy } from '@/i18n/namespaces/files'
import { BadRequestError, ConflictError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentCopyRun } from '@/lib/db/schema/document-copy-runs'
import { requireFolderWrite } from '@/lib/authz/folder-access'
import { documentShelf, shelfKey, shelfProjectId, type DocumentShelf } from '@/lib/documents/shelf'
import { requireShelfRead, requireShelfWrite, type ConcernsPagesOnly } from '@/lib/documents/shelf-authz'
import { requirePersonalShelfDoor } from '@/lib/documents/personal-shelf-door'
import { findShelfFolder } from '@/lib/documents/shelf-folders'
import { joinOfficePages } from '@/lib/office-shelf/office-pages'
import { enqueueJob } from '@/lib/jobs-queue/enqueue'
import { BFF_JOB_PRIORITY, requesterOf, type DocumentCopyRunPayload } from '@/lib/jobs-queue/types'
import type { RunPatch } from '@/lib/projects/run-store'
import { planFolderCopies, readableFolders, subtreeOf } from './folders'
import { copyNameOf } from './naming'
import { copyTargetOf, shelfOfTarget, sourceShelfOf, targetShelfOf } from './shelves'
import {
  failStalledDocumentCopyRun,
  findCopyCandidates,
  findCopyCandidatesInFolders,
  findFolderCandidates,
  findDocumentCopyRun,
  insertDocumentCopyRun,
  updateDocumentCopyRun,
  type CopyCandidate,
} from './repository'
import {
  DOCUMENT_COPY_RUN_LIFECYCLE,
  DOCUMENT_COPY_RUN_MAX,
  isCopyRunWorking,
  type CopyItem,
  type CopyRefusal,
  type DocumentCopyRunStatus,
  type DocumentCopyRunView,
  type ResolveDocumentCopyRun,
  type StartDocumentCopyRun,
} from './types'

export function documentCopyRunView(run: DocumentCopyRun): DocumentCopyRunView {
  const named = new Set([...run.items.map((item) => item.id), ...run.refusals.map((refusal) => refusal.id)])
  return {
    id: run.id,
    status: run.status,
    target: copyTargetOf(targetShelfOf(run)),
    folderId: run.targetFolderId,
    total: named.size,
    copied: run.copied.map(({ kind, id, copyId, filename, replaced }) => ({
      ...(kind ? { kind } : {}),
      id,
      copyId,
      filename,
      ...(replaced ? { replaced } : {}),
    })),
    refused: run.refusals,
    conflicts: run.conflicts,
    skipped: run.skippedIds,
    removed: run.removed,
    removeFailed: run.removeFailures,
  }
}

function shelfOfSelection(session: AuthorizedSession, shelves: readonly (DocumentShelf | null)[]): DocumentShelf {
  const [shelf] = shelves
  if (!shelf || shelves.some((other) => !other || shelfKey(other) !== shelfKey(shelf))) {
    throw new BadRequestError('The selected files and folders must all lie on one shelf.')
  }
  if (shelf.kind === 'personal' && shelf.userId !== session.userId) throw new NotFoundError()
  return shelf
}

interface CopyShelves {
  source: DocumentShelf
  into: DocumentShelf
  across: boolean
}

async function authorizeCopy(
  session: AuthorizedSession,
  { source, into, across }: CopyShelves,
  folderId: string | null,
  pagesOnly: ConcernsPagesOnly
): Promise<void> {
  if (!across) {
    await requireShelfWrite(session, source, pagesOnly)
    return
  }
  await requireShelfRead(session, source)
  await requireShelfWrite(session, into, pagesOnly)
  if (into.kind === 'project') await requireFolderWrite(session, into.projectId, [folderId])
  if (into.kind !== 'office_shelf') return
  const { isUnderStandards } = await import('@/lib/office-shelf/service')
  if (await isUnderStandards(session, folderId)) {
    throw new UnprocessableError('A file comes under the office’s standards only as a norm, never as a copy from another shelf.')
  }
}

async function enqueueRun(
  session: AuthorizedSession,
  run: DocumentCopyRun,
  kind: 'copy_items' | 'remove_copied_items',
  from: DocumentCopyRunStatus
): Promise<void> {
  const payload: DocumentCopyRunPayload = { runId: run.id, requester: requesterOf(session) }
  try {
    await enqueueJob({
      kind,
      organizationId: session.organizationId,
      payload,
      priority: BFF_JOB_PRIORITY.interactive,
      jobId: run.jobId ?? undefined,
    })
  } catch (error) {
    await updateDocumentCopyRun(session.organizationId, run.id, [from], { status: 'failed', finishedAt: new Date() })
    throw error
  }
}

interface CopySelection {
  items: CopyItem[]
  refusals: CopyRefusal[]
}

async function planSelection(
  session: AuthorizedSession,
  { source: shelf, into, across }: CopyShelves,
  input: { target: string | null; documentIds: string[]; folderIds: string[] },
  docs: readonly CopyCandidate[]
): Promise<CopySelection> {
  const t = await getTranslations(filesCopy)
  const copyWord = t('copyRun.copyWord')
  const target = input.target
  const targetFolder = target ? await findShelfFolder(into, session.organizationId, target) : undefined
  if (target && !targetFolder) throw new NotFoundError('Folder not found')
  const folders =
    input.folderIds.length > 0
      ? planFolderCopies(
          input.folderIds,
          await readableFolders(session, shelf),
          { id: target, path: targetFolder?.path ?? '', across },
          copyWord
        )
      : { items: [], refusals: [], copiedFolderIds: [] }
  const inFolders = await findCopyCandidatesInFolders(
    session.organizationId,
    session.userId,
    shelf,
    folders.copiedFolderIds,
    DOCUMENT_COPY_RUN_MAX + 1
  )
  const copiedFolders = new Set(folders.copiedFolderIds)
  const items: CopyItem[] = [
    ...folders.items,
    ...inFolders.map((doc) => ({ id: doc.id, name: copyNameOf(doc, false, copyWord), into: doc.folderId ?? undefined })),
  ]
  for (const doc of docs) {
    if (doc.folderId && copiedFolders.has(doc.folderId)) continue
    const duplicate = !across && (doc.folderId ?? null) === target
    items.push({ id: doc.id, name: copyNameOf(doc, duplicate, copyWord), ...(duplicate ? { choice: 'keep_both' as const } : {}) })
  }
  const seen = new Set(docs.map((doc) => doc.id))
  const refusals: CopyRefusal[] = [
    ...folders.refusals,
    ...input.documentIds.filter((id) => !seen.has(id)).map((id) => ({ id, reason: 'gone' as const })),
  ]
  if (items.length + refusals.length <= DOCUMENT_COPY_RUN_MAX) return { items, refusals }
  return {
    items: [],
    refusals: [
      ...input.folderIds.map((id) => ({ kind: 'folder' as const, id, reason: 'too_many' as const })),
      ...input.documentIds.map((id) => ({ id, reason: 'too_many' as const })),
    ],
  }
}

export async function startDocumentCopyRun(session: AuthorizedSession, input: StartDocumentCopyRun): Promise<DocumentCopyRunView> {
  const target = input.folderId
  const documentIds = [...new Set(input.documentIds)]
  const folderIds = [...new Set(input.folderIds ?? [])]
  const docs = await findCopyCandidates(session.organizationId, session.userId, documentIds)
  const folders = await findFolderCandidates(session.organizationId, folderIds)
  if (docs.length + folders.length === 0) throw new NotFoundError('None of the selected files or folders was found.')
  const source = shelfOfSelection(session, [...docs, ...folders].map(documentShelf))
  const into = input.target ? shelfOfTarget(input.target, session.userId) : source
  const shelves = { source, into, across: shelfKey(into) !== shelfKey(source) }
  const arriving = docs.map((doc) => ({ name: doc.filename, type: doc.contentType ?? '' }))
  await authorizeCopy(session, shelves, target, async () => folders.length === 0 && (await joinOfficePages(session.organizationId, arriving, target)))
  const { items, refusals } = await planSelection(session, shelves, { target, documentIds, folderIds }, docs)

  const run = await insertDocumentCopyRun({
    organizationId: session.organizationId,
    scope: source.kind,
    projectId: shelfProjectId(source),
    targetScope: into.kind,
    targetProjectId: shelfProjectId(into),
    requestedBy: session.userId,
    status: 'copying',
    targetFolderId: target,
    items,
    refusals,
    jobId: randomUUID(),
  })
  await enqueueRun(session, run, 'copy_items', 'copying')
  return documentCopyRunView(run)
}

async function ownRun(session: AuthorizedSession, runId: string): Promise<DocumentCopyRun> {
  const run = await findDocumentCopyRun(session.organizationId, runId)
  if (!run || run.requestedBy !== session.userId) throw new NotFoundError('Run not found')
  if ([sourceShelfOf(run), targetShelfOf(run)].some((shelf) => shelf.kind === 'personal')) requirePersonalShelfDoor(session)
  return run
}

export async function getDocumentCopyRun(session: AuthorizedSession, runId: string): Promise<DocumentCopyRunView> {
  const run = await ownRun(session, runId)
  if (!isCopyRunWorking(run)) return documentCopyRunView(run)
  const stalled = await failStalledDocumentCopyRun(session.organizationId, run.id)
  return documentCopyRunView(stalled ?? run)
}

export async function resolveDocumentCopyRun(
  session: AuthorizedSession,
  runId: string,
  input: ResolveDocumentCopyRun
): Promise<DocumentCopyRunView> {
  const run = await ownRun(session, runId)
  if (run.status !== 'copied') throw new ConflictError('This copy is not waiting for an answer.')
  const answers = new Map(input.choices.map((answer) => [answer.documentId, answer.choice]))
  const answered = run.conflicts.filter((entry) => answers.has(entry.documentId))
  if (answered.length === 0) throw new ConflictError('None of these files waits for an answer.')
  const itemOf = new Map(run.items.map((item) => [item.id, item]))
  const resent: CopyItem[] = []
  const skipped: string[] = []
  for (const { documentId, conflict } of answered) {
    const choice = answers.get(documentId)
    const item = itemOf.get(documentId)
    const file = { id: documentId, name: item?.name ?? conflict.name, ...(item?.into ? { into: item.into } : {}) }
    if (item?.kind === 'folder' && choice !== 'skip') {
      if (choice === 'replace') throw new BadRequestError('A folder is never replaced: keep both or skip it.')
      resent.push({ ...item, choice: 'keep_both' }, ...subtreeOf(run.items, documentId))
    } else if (choice === 'replace') resent.push({ ...file, choice, replaces: conflict.existingDocumentId })
    else if (choice === 'keep_both') resent.push({ ...file, choice })
    else skipped.push(documentId)
  }
  const conflicts = run.conflicts.filter((entry) => !answers.has(entry.documentId))
  const skippedIds = [...run.skippedIds, ...skipped]
  if (resent.length === 0) {
    const saved = await updateDocumentCopyRun(session.organizationId, run.id, ['copied'], { conflicts, skippedIds })
    if (!saved) throw new ConflictError('This copy changed while it was answered.')
    return documentCopyRunView(saved)
  }
  const patch: RunPatch<DocumentCopyRun> = {
    status: 'copying',
    items: [...run.items, ...resent],
    conflicts,
    skippedIds,
    jobId: randomUUID(),
    finishedAt: null,
  }
  const resolving = await updateDocumentCopyRun(session.organizationId, run.id, DOCUMENT_COPY_RUN_LIFECYCLE.sourcesOf('resolve'), patch)
  if (!resolving) throw new ConflictError('This copy changed while it was answered.')
  await enqueueRun(session, resolving, 'copy_items', 'copying')
  return documentCopyRunView(resolving)
}

export async function removeDocumentCopyRun(session: AuthorizedSession, runId: string): Promise<DocumentCopyRunView> {
  const run = await ownRun(session, runId)
  if (!run.copied.some((item) => !item.replaced)) throw new ConflictError('This copy made nothing that can be taken back.')
  const removing = await updateDocumentCopyRun(session.organizationId, run.id, DOCUMENT_COPY_RUN_LIFECYCLE.sourcesOf('remove'), {
    status: 'removing',
    removeCursor: 0,
    removed: [],
    removeFailures: [],
    jobId: randomUUID(),
    finishedAt: null,
  })
  if (!removing) throw new ConflictError('This copy is still running.')
  await enqueueRun(session, removing, 'remove_copied_items', 'removing')
  return documentCopyRunView(removing)
}
