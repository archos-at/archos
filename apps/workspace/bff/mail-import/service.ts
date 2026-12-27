import 'server-only'
import { randomUUID } from 'node:crypto'
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import { BodyOverlongError, readBoundedBody } from '@/lib/api/bounded-body'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isMailImportEnabled } from '@/lib/authz/feature-flags'
import { hasPermission, ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { requireProjectAccess } from '@/lib/authz/projects'
import { MAIL_IMPORT_LIFECYCLE, type MailImport } from '@/lib/db/schema/mail-imports'
import { requireShelfWrite } from '@/lib/documents/shelf-authz'
import { decodeDocumentListCursor, encodeDocumentListCursor } from '@/lib/documents/list-cursor'
import { projectShelf } from '@/lib/documents/shelf'
import { BFF_JOB_PRIORITY, requesterOf } from '@/lib/jobs-queue/types'
import { enqueueJob } from '@/lib/jobs-queue/enqueue'
import { formatBytes } from '@/lib/format'
import { forgetBlobs, projectHome, storeBlob } from '@/lib/files/blobs'
import { assertWithinStorageQuota } from '@/lib/storage/service'
import { MAIL_ARCHIVE_EXTENSIONS, MAIL_IMPORT_PART_BYTES, maxArchiveBytes } from './config'
import * as repository from './repository'
import {
  MAIL_IMPORT_LIST_PAGE_SIZE,
  type MailImportList,
  type MailImportListQuery,
  type MailImportUploadPlan,
  type MailImportView,
  type StartMailImportInput,
} from './types'
import { sealImportBatch } from './upload-batch'

const ARCHIVE_PART_TYPE = 'application/octet-stream'

export async function listMailImports(
  session: AuthorizedSession,
  projectId: string,
  query: MailImportListQuery = {},
): Promise<MailImportList> {
  await requireProjectAccess(session, projectId, 'project:view')
  const cursor = query.cursor ? decodeDocumentListCursor(query.cursor) : null
  const page = await repository.listProjectMailImports(session.organizationId, projectId, {
    limit: query.limit ?? MAIL_IMPORT_LIST_PAGE_SIZE,
    cursor,
  })
  return {
    imports: page.rows.map((row) => toView(row, session)),
    nextCursor: page.next ? encodeDocumentListCursor(page.next) : null,
    maxSizeBytes: maxArchiveBytes(),
    partSize: MAIL_IMPORT_PART_BYTES,
  }
}

export async function startMailImport(
  session: AuthorizedSession,
  projectId: string,
  input: StartMailImportInput,
): Promise<MailImportUploadPlan> {
  requireEnabled(session)
  await requireShelfWrite(session, projectShelf(projectId))
  assertArchiveAccepted(input)
  await assertWithinStorageQuota(session.organizationId, input.sizeBytes)

  const open = await repository.findOpenMailImportOf(session.organizationId, projectId, session.userId)
  if (open) {
    throw new ConflictError('An import of yours is still running in this project.', { importId: open.id })
  }

  const row = await repository.insertMailImport({
    id: randomUUID(),
    organizationId: session.organizationId,
    projectId,
    userId: session.userId,
    userEmail: session.email || null,
    filename: input.filename,
    sizeBytes: input.sizeBytes,
  })
  if (!row) throw new ConflictError('An import of yours is still running in this project.')
  return uploadPlan(row, session)
}

export async function resumeMailImportUpload(
  session: AuthorizedSession,
  projectId: string,
  importId: string,
): Promise<MailImportUploadPlan> {
  return uploadPlan(await ownedUpload(session, projectId, importId), session)
}

export async function putMailImportPart(
  session: AuthorizedSession,
  projectId: string,
  importId: string,
  partNumber: number,
  request: Request,
): Promise<{ partNumber: number }> {
  const row = await ownedUpload(session, projectId, importId)
  const expected = expectedPartSize(row.sizeBytes, partNumber)
  const declared = Number(request.headers.get('content-length') ?? Number.NaN)
  if (Number.isFinite(declared) && declared !== expected) {
    throw new BadRequestError(`Part ${partNumber} must be ${expected} bytes`, { expected, declared })
  }
  const bytes = await readPart(request, expected, partNumber)
  const fileId = await storeBlob(session.organizationId, { home: projectHome(projectId), contentType: ARCHIVE_PART_TYPE, bytes })
  const { recorded, replaced } = await repository.recordMailImportPart(session.organizationId, row.id, partNumber, fileId)
  if (!recorded) {
    await forgetBlobs(session.organizationId, [fileId])
    throw new ConflictError('The import is no longer receiving its archive.')
  }
  if (replaced) await forgetBlobs(session.organizationId, [replaced])
  return { partNumber }
}

export async function completeMailImportUpload(
  session: AuthorizedSession,
  projectId: string,
  importId: string,
): Promise<MailImportView> {
  requireEnabled(session)
  const row = await ownedUpload(session, projectId, importId)
  const missing = missingParts(row.sizeBytes, row.partFileIds)
  if (missing.length > 0) {
    throw new ConflictError('The archive has not been sent completely.', { missingParts: missing.slice(0, 50) })
  }

  const queued = await repository.updateMailImport(session.organizationId, row.id, ['uploading'], { status: 'queued' })
  if (!queued) throw new ConflictError('The import was cancelled meanwhile.')
  await enqueueJob({
    kind: 'mail_import',
    organizationId: session.organizationId,
    priority: BFF_JOB_PRIORITY.bulk,
    payload: { importId: row.id, projectId, requester: requesterOf(session) },
  })
  return toView(queued, session)
}

function mayCancel(row: MailImport, session: Pick<AuthorizedSession, 'userId' | 'role' | 'permissions'>): boolean {
  return row.userId === session.userId || hasPermission(session, ORG_PERMISSIONS.projectsAdminister)
}

export async function cancelMailImport(
  session: AuthorizedSession,
  projectId: string,
  importId: string,
): Promise<MailImportView> {
  await requireProjectAccess(session, projectId, 'project:view')
  const row = await repository.findMailImport(session.organizationId, projectId, importId)
  if (!row) throw new NotFoundError('Import not found')
  if (!mayCancel(row, session)) throw new ForbiddenError()
  if (!isOpen(row)) return toView(row, session)

  const now = new Date()
  const cancelled = await repository.updateMailImport(session.organizationId, row.id, MAIL_IMPORT_LIFECYCLE.sourcesOf('cancel'), {
    status: 'cancelled',
    completedAt: now,
    inflightPosition: null,
    inflightFolderId: null,
  })
  if (!cancelled) return toView((await repository.findMailImport(session.organizationId, projectId, importId)) ?? row, session)
  await sealImportBatch(cancelled)
  try {
    await discardStaging(cancelled)
  } catch (cause) {
    console.error(`[mail-import] could not delete the staged archive of ${cancelled.id}:`, cause)
  }
  return toView(cancelled, session)
}

export async function discardStaging(row: MailImport): Promise<void> {
  const kept = await forgetBlobs(row.organizationId, heldParts(row.partFileIds))
  if (kept.length > 0) throw new Error(`${kept.length} parts of the archive of import ${row.id} could not be forgotten yet`)
  await repository.updateMailImport(row.organizationId, row.id, MAIL_IMPORT_LIFECYCLE.finalStates, {
    partFileIds: [],
    stagingDeletedAt: new Date(),
  })
}

export function heldParts(partFileIds: readonly (string | null)[]): string[] {
  return partFileIds.filter((id): id is string => id !== null)
}

export function toView(
  row: MailImport,
  session: Pick<AuthorizedSession, 'userId' | 'role' | 'permissions'>,
): MailImportView {
  return {
    id: row.id,
    filename: row.filename,
    sizeBytes: Number(row.sizeBytes),
    status: row.status,
    startedBy: { userId: row.userId, email: row.userEmail },
    ownedByViewer: row.userId === session.userId,
    cancellable: isOpen(row) && mayCancel(row, session),
    folderId: row.rootFolderId,
    totalItems: row.totalItems,
    processedItems: row.nextPosition,
    mailsFiled: row.mailsFiled,
    filesFiled: row.filesFiled,
    itemsSkipped: row.itemsSkipped,
    filesSkipped: row.filesSkipped,
    threadsCreated: row.threadsCreated,
    threadsAppended: row.threadsAppended,
    alreadyInProject: row.alreadyInProject,
    skippedSamples: row.skippedSamples,
    errorCode: row.errorCode,
    error: row.lastError,
    createdAt: new Date(row.createdAt).toISOString(),
    completedAt: row.completedAt ? new Date(row.completedAt).toISOString() : null,
  }
}

export function partCountFor(sizeBytes: number): number {
  return Math.max(1, Math.ceil(sizeBytes / MAIL_IMPORT_PART_BYTES))
}

export function expectedPartSize(sizeBytes: number, partNumber: number): number {
  const count = partCountFor(sizeBytes)
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > count) {
    throw new BadRequestError(`Part number must be between 1 and ${count}`)
  }
  return partNumber < count ? MAIL_IMPORT_PART_BYTES : sizeBytes - MAIL_IMPORT_PART_BYTES * (count - 1)
}

export function missingParts(sizeBytes: number, partFileIds: readonly (string | null)[]): number[] {
  const missing: number[] = []
  for (let n = 1; n <= partCountFor(sizeBytes); n += 1) {
    if (!partFileIds[n - 1]) missing.push(n)
  }
  return missing
}

async function readPart(request: Request, expected: number, partNumber: number): Promise<Uint8Array> {
  try {
    return await readBoundedBody(request, { expectedLength: expected, maxBytes: expected })
  } catch (error) {
    if (error instanceof BodyOverlongError) {
      throw new BadRequestError(`Part ${partNumber} must be ${expected} bytes`, { expected })
    }
    throw error
  }
}

function assertArchiveAccepted(input: StartMailImportInput): void {
  const lower = input.filename.toLowerCase()
  if (!MAIL_ARCHIVE_EXTENSIONS.some((extension) => lower.endsWith(extension))) {
    throw new BadRequestError('Only Outlook archives (.pst, .ost) can be imported', {
      accepted: [...MAIL_ARCHIVE_EXTENSIONS],
    })
  }
  const max = maxArchiveBytes()
  if (input.sizeBytes > max) {
    throw new BadRequestError(`The archive exceeds the maximum of ${formatBytes(max, 'en')}`, {
      maxSizeBytes: max,
      fileSize: input.sizeBytes,
    })
  }
}

function requireEnabled(session: AuthorizedSession): void {
  if (!isMailImportEnabled(session)) throw new ForbiddenError('Mail import is not enabled for this organization')
}

async function ownedUpload(session: AuthorizedSession, projectId: string, importId: string): Promise<MailImport> {
  await requireShelfWrite(session, projectShelf(projectId))
  const row = await repository.findMailImport(session.organizationId, projectId, importId)
  if (!row || row.userId !== session.userId) throw new NotFoundError('Import not found')
  if (row.status !== 'uploading') throw new ConflictError('The import is no longer receiving its archive.')
  return row
}

function uploadPlan(row: MailImport, session: AuthorizedSession): MailImportUploadPlan {
  const count = partCountFor(Number(row.sizeBytes))
  return {
    import: toView(row, session),
    partSize: MAIL_IMPORT_PART_BYTES,
    partCount: count,
    uploadedParts: Array.from({ length: count }, (_, index) => index + 1).filter((n) => row.partFileIds[n - 1]),
  }
}

function isOpen(row: MailImport): boolean {
  return row.status === 'uploading' || row.status === 'queued' || row.status === 'importing'
}
