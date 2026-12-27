import 'server-only'
import { randomUUID } from 'node:crypto'
import { BadRequestError, ConflictError, EmptyFileError, FileTooLargeError, ForbiddenError, InsufficientStorageError } from '@/lib/api/errors'
import { FOLDER_READ_ONLY_REASON } from '@/lib/authz/folder-access-rule'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { MailImport, MailImportSkippedSample, MailImportSkipReason } from '@/lib/db/schema/mail-imports'
import { resolveShelfFolderPath } from '@/lib/documents/folder-path'
import { hasPassedScreening } from '@/lib/documents/document-reader'
import { documentNameKey, documentNameMatchKey } from '@/lib/documents/name-match'
import { findLiveDocumentByFilename } from '@/lib/documents/repository'
import { uploadDocument } from '@/lib/documents/shelf-upload'
import { admitFileBeforeReading } from '@/lib/documents/upload-admission'
import { projectShelf } from '@/lib/documents/shelf'
import { FOLDER_NAME_TAKEN } from '@/lib/documents/shelf-folders'
import type { MailInFlight, SettledAttachment } from '@/lib/jobs-queue/types'
import { createProjectFolder, ensureProjectFolderPaths } from '@/lib/projects/folder-service'
import { domainOf as domainOfAddress } from '@/lib/mail-thread/mail-threading'
import type { NameMatch } from '@/lib/upload-screening/name-screen'
import { ScreenedUploadError } from '@/lib/upload-screening/service'
import { exclusionsByTerm } from '@/lib/upload-screening/name-stop'
import { recordJobUploadExclusions } from '@/lib/upload-batches/service'
import {
  appendArchiveEntry,
  FolderTree,
  type ArchiveFiling,
  type ArchiveMailFolder,
} from '@/lib/mail-thread/archive'
import { archiveMessageOf, type ArchiveAttachmentOutcome } from '@/lib/mail-thread/archive-entry'
import { mailOriginIngestFacts, type MailOriginIngestFacts } from '@/lib/mail-thread/ingest-facts'
import type { MailThreadLocale } from '@/lib/mail-thread/mail-thread-vocabulary'
import {
  AttachmentTooLargeError,
  AttachmentUnreadableError,
  readArchiveAttachment,
  type ArchiveAttachment,
  type ArchiveMail,
  type ArchiveRef,
} from './archive-client'
import { attachmentFilename, mailFolderName, numbered, numberedFilename, outlookFolderPath } from './naming'
import { markInflight } from './repository'
import { importBatchWithRoom, type ImportBatch } from './upload-batch'

const MAX_NAME_ATTEMPTS = 50

export class SliceBudgetSpentError extends Error {
  constructor() {
    super('The slice budget was spent in the middle of a mail')
    this.name = 'SliceBudgetSpentError'
  }
}

export class ImportMovedOnError extends Error {
  constructor() {
    super('The import is no longer at this mail')
    this.name = 'ImportMovedOnError'
  }
}

export class MailImportQuotaError extends Error {
  constructor() {
    super('The organization’s storage quota is full.')
    this.name = 'MailImportQuotaError'
  }
}

export class ThreadBusyError extends Error {
  constructor() {
    super('The mail’s E-Mail-Verlauf is being written by another filing')
    this.name = 'ThreadBusyError'
  }
}

export interface FilingContext extends ArchiveFiling {
  mailImport: MailImport
  archive: ArchiveRef
  folders: Map<string, string>
  deadline: number
  inFlight: MailInFlight | null
  uploadBatch: ImportBatch
  threadBatch: ImportBatch | null
}

export interface FiledMail {
  folderName: string
  filesFiled: number
  filesSkipped: number
  skipped: MailImportSkippedSample[]
  nameStops: NameMatch[][]
  threadsCreated: number
  threadsAppended: number
  alreadyInProject: number
}

export async function recordNameStops(context: FilingContext, filed: FiledMail): Promise<void> {
  if (filed.nameStops.length === 0) return
  const { organizationId, userId } = context.mailImport
  await recordJobUploadExclusions(organizationId, context.uploadBatch.id, userId, exclusionsByTerm(filed.nameStops))
}

export function filingContext(
  input: Omit<FilingContext, 'folders' | 'deadline' | 'inFlight' | 'holder' | 'folderTree' | 'threadBatch' | 'locale'> & {
    deadline?: number
    inFlight?: MailInFlight | null
    locale: MailThreadLocale
  },
): FilingContext {
  return {
    deadline: Number.POSITIVE_INFINITY,
    inFlight: null,
    ...input,
    holder: randomUUID(),
    folderTree: new FolderTree(input.mailImport.organizationId, input.mailImport.projectId),
    threadBatch: null,
    folders: new Map(),
  }
}

export async function fileMail(context: FilingContext, mail: ArchiveMail): Promise<FiledMail> {
  const sent = mail.attachments.filter((attachment) => !attachment.inline)
  const folder = sent.some((attachment) => !attachment.embedded_message) ? await mailFolder(context, mail) : null
  const folderName = folder?.name ?? mailFolderName(mail.sent_at ?? mail.received_at, mail.sender)
  const result: FiledMail = {
    folderName,
    filesFiled: 0,
    filesSkipped: 0,
    skipped: [],
    nameStops: [],
    threadsCreated: 0,
    threadsAppended: 0,
    alreadyInProject: 0,
  }
  const origin = mailOriginOf(context, mail)
  const outcomes: ArchiveAttachmentOutcome[] = []
  const settled = settledAttachments(context, mail, folder)
  const claimed = new Set(settled.flatMap((entry) => (entry.filed ? [documentNameMatchKey(entry.filename)] : [])))

  for (const attachment of sent) {
    let outcome = settled.find((entry) => entry.index === attachment.index)
    if (!outcome) {
      if (Date.now() >= context.deadline) throw new SliceBudgetSpentError()
      outcome = { index: attachment.index, ...(await fileAttachment(context, mail, folder, attachment, claimed, origin)) }
      settled.push(outcome)
    }
    if (outcome.filed) {
      result.filesFiled += 1
      outcomes.push({
        index: attachment.index,
        filename: attachment.filename,
        filed: true,
        documentId: outcome.documentId,
        documentName: outcome.filename,
        folderId: outcome.folderId,
      })
      continue
    }
    result.filesSkipped += 1
    result.skipped.push({ mail: folderName, file: attachment.filename, reason: outcome.reason })
    if (outcome.nameStop) result.nameStops.push(outcome.nameStop)
    outcomes.push({ index: attachment.index, filename: attachment.filename, filed: false, reason: outcome.reason })
  }

  const entry = await appendArchiveEntry(context, mail, { outcomes, folder: folder ? await folderOf(context, folder) : null })
  if (entry.kind === 'busy') throw new ThreadBusyError()
  if (entry.kind === 'already_in_project') result.alreadyInProject = 1
  else {
    result.threadsCreated = entry.threadCreated ? 1 : 0
    result.threadsAppended = entry.threadJoined ? 1 : 0
  }
  return result
}

function settledAttachments(context: FilingContext, mail: ArchiveMail, folder: MailFolder | null): SettledAttachment[] {
  if (!folder) return []
  if (context.inFlight?.position !== mail.position || context.inFlight.folderId !== folder.id) {
    context.inFlight = { position: mail.position, folderId: folder.id, attachments: [] }
  }
  return context.inFlight.attachments
}

function mailOriginOf(context: FilingContext, mail: ArchiveMail): MailOriginIngestFacts {
  const message = archiveMessageOf(mail, new Date(context.mailImport.createdAt))
  return mailOriginIngestFacts(
    {
      sentAt: message.sentAt,
      receivedAt: message.receivedAt,
      senderName: message.sender?.name ?? null,
      senderDomain: domainOfAddress(message.sender?.address),
      signerDomain: null,
      senderTrust: 'not_checked',
    },
    { threadDocumentId: null, locale: context.locale },
  )
}

async function folderOf(context: FilingContext, folder: MailFolder): Promise<ArchiveMailFolder> {
  const path = await resolveShelfFolderPath(
    projectShelf(context.mailImport.projectId),
    folder.id,
    context.session.organizationId,
  )
  return { id: folder.id, path: path ?? '' }
}

interface MailFolder {
  id: string
  name: string
}

async function mailFolder(context: FilingContext, mail: ArchiveMail): Promise<MailFolder> {
  const { mailImport, session } = context
  if (mailImport.inflightPosition === mail.position && mailImport.inflightFolderId) {
    const path = await resolveShelfFolderPath(
      projectShelf(mailImport.projectId),
      mailImport.inflightFolderId,
      session.organizationId,
    )
    if (path !== null) return { id: mailImport.inflightFolderId, name: path.split('/').pop() ?? path }
  }
  const parentId = await outlookFolder(context, mail.folder_path)
  const folder = await createFolderWithFreeName(context, parentId, mailFolderName(mail.sent_at ?? mail.received_at, mail.sender))
  if (!(await markInflight(session.organizationId, mailImport.id, mail.position, folder.id))) {
    throw new ImportMovedOnError()
  }
  return folder
}

async function outlookFolder(context: FilingContext, outlookPath: readonly string[]): Promise<string> {
  const path = outlookFolderPath(outlookPath)
  if (!path) return context.archiveFolderId
  const known = context.folders.get(path)
  if (known) return known

  const ensured = await ensureProjectFolderPaths(
    { projectId: context.mailImport.projectId, parentId: context.archiveFolderId, paths: [path] },
    context.session,
  )
  const id = ensured.ok ? ensured.folderIdByPath[path] : undefined
  if (!id) throw new Error(`could not create the folder ${path}: ${ensured.ok ? 'no id' : ensured.error}`)
  context.folders.set(path, id)
  return id
}

export async function createFolderWithFreeName(
  context: Pick<FilingContext, 'session' | 'mailImport'>,
  parentId: string | null,
  name: string,
): Promise<MailFolder> {
  for (let n = 1; n <= MAX_NAME_ATTEMPTS; n += 1) {
    const candidate = numbered(name, n)
    const created = await createProjectFolder(
      { projectId: context.mailImport.projectId, parentId, name: candidate },
      context.session,
    )
    if (created.ok) return { id: created.folder.id, name: created.folder.name }
    if (created.error !== FOLDER_NAME_TAKEN) throw new Error(`could not create the folder ${candidate}: ${created.error}`)
  }
  throw new Error(`no free folder name for ${name} after ${MAX_NAME_ATTEMPTS} attempts`)
}

type AttachmentOutcome =
  | { filed: true; filename: string; documentId: string; folderId: string }
  | { filed: false; reason: MailImportSkipReason; nameStop?: NameMatch[] }

async function fileAttachment(
  context: FilingContext,
  mail: ArchiveMail,
  folder: MailFolder | null,
  attachment: ArchiveAttachment,
  claimed: Set<string>,
  origin: MailOriginIngestFacts,
): Promise<AttachmentOutcome> {
  if (attachment.embedded_message || !folder) return { filed: false, reason: 'embedded_message' }
  const desired = attachmentFilename(folder.name, attachment.filename)
  const refused = await refusalBeforeReading(context.session, desired, attachment.size)
  if (refused) return { filed: false, reason: refused }

  let bytes: Uint8Array
  try {
    bytes = await readArchiveAttachment(context.archive, mail.position, attachment.index)
  } catch (error) {
    if (error instanceof AttachmentTooLargeError) return { filed: false, reason: 'size' }
    if (error instanceof AttachmentUnreadableError) return { filed: false, reason: 'unreadable' }
    throw error
  }
  return fileBytes(context, folder.id, desired, attachment.filename, bytes, attachment.content_type ?? '', claimed, origin)
}

async function refusalBeforeReading(
  session: AuthorizedSession,
  filename: string,
  size: number,
): Promise<MailImportSkipReason | null> {
  try {
    await admitFileBeforeReading(session, { filename, size })
  } catch (error) {
    const reason = refusalReason(error)
    if (reason) return reason
    throw error
  }
  return null
}

function refusalReason(error: unknown): MailImportSkipReason | null {
  if (error instanceof FileTooLargeError) return 'size'
  if (error instanceof EmptyFileError) return 'empty'
  if (error instanceof BadRequestError) return 'type'
  if (error instanceof ScreenedUploadError) return 'screened'
  if (error instanceof ForbiddenError && isFolderReadOnly(error.details)) return 'access'
  if (error instanceof ConflictError) return 'name_taken'
  return null
}

function isFolderReadOnly(details: unknown): boolean {
  return typeof details === 'object' && details !== null && 'reason' in details && details.reason === FOLDER_READ_ONLY_REASON
}

async function fileBytes(
  context: FilingContext,
  folderId: string,
  desired: string,
  arrivedAs: string,
  bytes: Uint8Array,
  contentType: string,
  claimed: Set<string>,
  origin: MailOriginIngestFacts,
): Promise<AttachmentOutcome> {
  const free = await freeFilename(context, folderId, desired, claimed)
  claimed.add(documentNameMatchKey(free.filename))
  if (free.filedAs) return { filed: true, filename: free.filename, documentId: free.filedAs, folderId }
  const file = new File([bytes as Uint8Array<ArrayBuffer>], free.filename, { type: contentType })
  context.uploadBatch = await importBatchWithRoom(context.session, context.mailImport, context.uploadBatch)
  try {
    const uploaded = await uploadDocument(
      context.session,
      {
        projectId: context.mailImport.projectId,
        folderId,
        onConflict: 'replace',
        file,
        arrivedAs,
        priority: 'bulk',
        uploadBatchId: context.uploadBatch.id,
        mailOrigin: origin,
      },
      context.request,
    )
    if (!uploaded.unchanged) context.uploadBatch.documents += 1
    return { filed: true, filename: free.filename, documentId: uploaded.documentId, folderId }
  } catch (error) {
    if (error instanceof InsufficientStorageError) throw new MailImportQuotaError()
    if (error instanceof ScreenedUploadError) return { filed: false, reason: 'screened', nameStop: error.matches }
    const reason = refusalReason(error)
    if (reason) return { filed: false, reason }
    throw error
  }
}

interface FreeName {
  filename: string
  filedAs: string | null
}

async function freeFilename(
  context: FilingContext,
  folderId: string,
  desired: string,
  claimed: ReadonlySet<string>,
): Promise<FreeName> {
  for (let n = 1; n <= MAX_NAME_ATTEMPTS; n += 1) {
    const candidate = documentNameKey(numberedFilename(desired, n))
    if (claimed.has(documentNameMatchKey(candidate))) continue
    const state = await nameStateFor(context, folderId, candidate)
    if (state.kind === 'free') return { filename: candidate, filedAs: null }
    if (state.kind === 'filed') return { filename: candidate, filedAs: state.documentId }
  }
  throw new Error(`no free filename for ${desired} after ${MAX_NAME_ATTEMPTS} attempts`)
}

async function nameStateFor(
  context: FilingContext,
  folderId: string,
  filename: string,
): Promise<{ kind: 'free' | 'taken' } | { kind: 'filed'; documentId: string }> {
  const existing = await findLiveDocumentByFilename(context.session.organizationId, { folderId }, filename)
  if (!existing || hasPassedScreening(existing)) return { kind: 'free' }
  return existing.createdBy === context.session.userId ? { kind: 'filed', documentId: existing.id } : { kind: 'taken' }
}
