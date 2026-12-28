import 'server-only'
import { v5 as uuidv5 } from 'uuid'
import { NotFoundError } from '@/lib/api/errors'
import { folderReadOnlyError, getProjectFolderAccess } from '@/lib/authz/folder-access'
import { assertIfcMayBeFiledIn } from '@/lib/projects/ifc-folder-guard'
import { joinOfficePages } from '@/lib/office-shelf/office-pages'
import { acceptedUploadBatchId } from '@/lib/upload-batches/service'
import { auditMailRelease, auditScreeningOverride, type NameGateResult } from '@/lib/upload-screening/service'
import { assertMayReplaceHeld } from '@/lib/upload-screening/quarantine-reviewers'
import { recordAuditEvent } from '@/lib/audit/service'
import { isFiledMail, isFiledUnread } from '@/shared/config/project-formats'
import { declareDocuments } from '@/lib/files/declaration'
import { MAIL_RELEASED_HASH_KEY } from '@/lib/files/state-mapping'
import { deliveryOf } from './index-in-name'
import { leftToTheSweep } from './stale-pending'
import { admitDocument, copyFile, forgetFile, storeFile, type StoredFile } from '@/lib/storage/admission'
import { publishShelfChanged } from './shelf-live'
import { announceDocumentUploaded, uploadShelfOf } from '@/lib/analytics/ingest-events'
import { answered } from './file-answers'
import type { AuthorizedSession } from '@/lib/auth/types'
import { bestEffort } from '@/lib/best-effort'
import type { DocumentSubmitActor } from '@/lib/db/schema/document-versions'
import { internalRead, memberReader } from './document-reader'
import { documentReadFamily, type DocumentStatus } from './document-status'
import { FILING_CHOICE_METADATA_KEY, filingChoiceRecord } from './filing-choice'
import { resolveRevisionOf, type RevisionOfIgnoredReason } from './revision-upload'
import { documentNameKey } from './name-match'
import { NameConflictError, nameConflictWith } from './name-conflict'
import type { NameConflictResolution } from './name-conflict-wire'
import type { OlderRevisionChoice } from './sheet-revisions-wire'
import { refuseUnseenHolder } from './name-holder'
import { normalizeOriginPath, sanitizeOriginPath } from './origin-path'
import { resolveShelfFolderPath } from './folder-path'
import {
  findDocumentInOrg,
  findFreeDocumentName,
  findLiveDocumentByFilename,
  replaceDocumentFile,
  type DocumentNamePlace,
  type LiveDocumentNameHolder,
} from './repository'
import { ReplacedDocumentGoneError, retryRacedUpload } from './unique-conflicts'
import { recordUploadedVersionOrForget } from './version-creation'
import { findOpenVersion } from './version-repository'
import { projectShelf, shelfOwner, type DocumentShelf } from './shelf'
import { requireShelfWrite } from './shelf-authz'
import { admitUpload } from './upload-admission'
import { storedContentType } from './preview-types'
import { answeredStatusOf } from './upload-answer'
import { shelfCollectionName } from './shelf-collection'
import type { DocumentTypeTag } from './tag-vocabulary'
import type { MailOriginIngestFacts, MailThreadIngestFacts } from '@/lib/mail-thread/ingest-facts'

export type UploadPriority = 'interactive' | 'bulk'

export interface StoredSource {
  name: string
  type: string
  size: number
  fileId: string
  writtenBy?: DocumentSubmitActor
  copyOf?: { metadata: unknown }
}

export type UploadSource = File | StoredSource

export interface ShelfUploadInput {
  beforeDispatch?: (documentId: string) => Promise<void>
  file: UploadSource
  folderId: string | null
  originPath?: string | null
  screeningRelease?: boolean
  mailRelease?: boolean
  uploadBatchId?: string | null
  revisionOf?: string | null
  arrivedAs?: string
  priority?: UploadPriority
  documentType?: DocumentTypeTag
  mailThread?: MailThreadIngestFacts
  mailOrigin?: MailOriginIngestFacts
  originConversationId?: string | null
  onConflict: UploadConflictPolicy
  /** What `uploadKeyIn` reads: a repeat of a sending answers with the document the sending made. */
  uploadKey?: string | null
  /** `warn` refuses a file that becomes the next revision while its title block reads older than the current one. */
  olderRevision?: OlderRevisionChoice
  automatic?: { changeNote: string | null }
}

export type UploadConflictPolicy = NameConflictResolution | 'refuse' | { replaces: string }

export interface UploadDocumentResult {
  documentId: string
  status: DocumentStatus
  filename: string
  versionId?: string
  unchanged?: true
  replaced?: true
  skipped?: true
  existingDocumentId?: string
  revisionOfIgnored?: RevisionOfIgnoredReason
  staleDraft?: { versionId: string; versionNumber: number }
}

const FOLDER_SHELF_NAME: Record<DocumentShelf['kind'], string> = {
  project: 'project',
  office_shelf: 'the Bürobibliothek',
  personal: 'your own shelf',
}

async function uploadAuditEvent(
  session: AuthorizedSession,
  shelf: DocumentShelf,
  request: Request | undefined,
  event: {
    documentId: string
    filename: string
    fileSize: number
    collectionName: string
    folderId: string | null
    replaced: boolean
    revisionOf: string | null
    revisionOfIgnored: RevisionOfIgnoredReason | null
  },
): Promise<void> {
  if (shelf.kind === 'personal') {
    await recordAuditEvent({
      organizationId: session.organizationId,
      actor: { userId: session.userId, email: session.email },
      action: 'personal_shelf.document.uploaded',
      targetType: 'document',
      targetId: event.documentId,
      metadata: { fileSize: event.fileSize },
      request,
    })
    return
  }
  const located =
    shelf.kind === 'project' ? { projectId: shelf.projectId } : { collectionName: event.collectionName }
  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: shelf.kind === 'project' ? 'document.uploaded' : 'office_shelf.document.uploaded',
    targetType: 'document',
    targetId: event.documentId,
    filedIn: shelf.kind === 'project' ? { projectId: shelf.projectId, folderId: event.folderId } : null,
    metadata: {
      ...located,
      filename: event.filename.slice(0, 200),
      fileSize: event.fileSize,
      ...(event.replaced ? { replaced: true } : {}),
      ...(event.revisionOf ? { revisionOf: event.revisionOf.slice(0, 200) } : {}),
      ...(event.revisionOfIgnored ? { revisionOfIgnored: event.revisionOfIgnored } : {}),
    },
    request,
  })
}

interface PlaceUploadInput {
  shelf: DocumentShelf
  collectionName: string
  filename: string
  folderId: string | null
  originPath: string | null
  file: UploadSource
  arrivedAs: string | undefined
  metadata: Record<string, unknown> | null
  uploadBatchId: string | null
  revisionOfId: string | null
  revisionOfIgnored: RevisionOfIgnoredReason | null
  onConflict: UploadConflictPolicy
  uploadKey: string | null
  olderRevision: OlderRevisionChoice
  screeningOverridden: NameGateResult['overridden']
  mailReleased: boolean
}

type LeftAlone = { kind: 'unchanged' | 'skipped'; documentId: string; filename: string }

type Placed = LeftAlone | { kind: 'stored'; documentId: string; filename: string; replaced: boolean }

type Destination = { kind: 'new'; filename: string } | { kind: 'replace'; holder: LiveDocumentNameHolder } | LeftAlone

function namePlace(collectionName: string, folderId: string | null): DocumentNamePlace {
  return folderId === null ? { folderId: null, collectionName } : { folderId, collectionName }
}

function sameBytesReadable(holder: LiveDocumentNameHolder, contentHash: string): boolean {
  const settled = isFiledUnread(holder.filename) ? 'unindexed' : 'readable'
  return holder.contentHash === contentHash && documentReadFamily(holder.status) === settled
}

async function keepTitleBlockBeforeReplacing(session: AuthorizedSession, documentId: string, file: UploadSource, choice: OlderRevisionChoice): Promise<void> {
  const [{ getAccessibleDocument }, { keepCurrentTitleBlock, olderTitleBlockOf }, { OlderTitleBlockError }] = await Promise.all([
    import('./access'),
    import('./revision-title-block'),
    import('./older-revision'),
  ])
  const current = await getAccessibleDocument(session, documentId, 'read').catch(() => null)
  if (!current) return
  if (choice === 'accept' || !(file instanceof File)) {
    await keepCurrentTitleBlock(session, current).catch((error: unknown) => console.warn('[revisions] keeping the title block before the replace failed', error))
    return
  }
  const older = await olderTitleBlockOf(session, current, file)
  if (older) throw new OlderTitleBlockError(older)
}

async function destinationFor(session: AuthorizedSession, input: PlaceUploadInput, contentHash: string, request: Request | undefined): Promise<Destination> {
  const { filename, folderId, onConflict } = input
  if (typeof onConflict === 'object') {
    const named = await findDocumentInOrg(onConflict.replaces, session.organizationId, internalRead('identity'))
    if (!named) throw new ReplacedDocumentGoneError(onConflict.replaces)
    return replacing(session, named, filename, contentHash, request)
  }
  const place = namePlace(input.collectionName, folderId)
  const holder = await findLiveDocumentByFilename(session.organizationId, place, filename)
  if (!holder) return { kind: 'new', filename }
  const kept = { documentId: holder.id, filename: holder.filename }
  const freeName = () => findFreeDocumentName(session.organizationId, place, filename)
  switch (onConflict) {
    case 'keep_both':
      return { kind: 'new', filename: await freeName() }
    case 'skip':
      await refuseUnseenHolder(session, holder, filename)
      return { kind: 'skipped', ...kept }
    case 'refuse':
      await refuseUnseenHolder(session, holder, filename)
      if (sameBytesReadable(holder, contentHash)) return { kind: 'unchanged', ...kept }
      throw new NameConflictError(nameConflictWith(holder, filename, folderId, await freeName()))
    case 'replace':
      return replacing(session, holder, filename, contentHash, request)
  }
}

async function replacing(
  session: AuthorizedSession,
  holder: LiveDocumentNameHolder,
  filename: string,
  contentHash: string,
  request: Request | undefined,
): Promise<Destination> {
  await assertMayReplaceHeld(session, holder, filename)
  const { typedTextIntoHistory } = await import('@/lib/pages/replace-page')
  const wasTyping = await typedTextIntoHistory(session, holder.id, request)
  if (!wasTyping && sameBytesReadable(holder, contentHash)) return { kind: 'unchanged', documentId: holder.id, filename: holder.filename }
  return { kind: 'replace', holder }
}

async function skippedBeforeStoring(session: AuthorizedSession, input: PlaceUploadInput): Promise<LeftAlone | null> {
  if (input.onConflict !== 'skip') return null
  const holder = await findLiveDocumentByFilename(session.organizationId, namePlace(input.collectionName, input.folderId), input.filename)
  if (!holder) return null
  await refuseUnseenHolder(session, holder, input.filename)
  return { kind: 'skipped', documentId: holder.id, filename: holder.filename }
}

function storeSource(session: AuthorizedSession, shelf: DocumentShelf, file: UploadSource): Promise<StoredFile> {
  const housed = { ...shelfOwner(shelf, session.organizationId), conversationId: null }
  return file instanceof File
    ? storeFile(session.organizationId, housed, { body: file, contentType: storedContentType(file) })
    : answered(copyFile(session.organizationId, housed, { fileId: file.fileId, fileSize: file.size }))
}

/** The id every repeat of one sending gives its document: the same person's same bytes to the same place under the same name and key. */
function documentIdOfSending({ organizationId, userId }: AuthorizedSession, input: PlaceUploadInput, { contentHash }: StoredFile): string | null {
  const { uploadKey, collectionName, folderId, filename } = input
  if (uploadKey === null) return null
  return uuidv5(`document-upload:${JSON.stringify([organizationId, userId, uploadKey, collectionName, folderId, filename, contentHash])}`, uuidv5.URL)
}

function placeUpload(session: AuthorizedSession, input: PlaceUploadInput, stored: StoredFile, request: Request | undefined): Promise<Placed> {
  const idOfSending = documentIdOfSending(session, input, stored)
  return retryRacedUpload(async (): Promise<Placed> => {
    const madeBefore = idOfSending && (await findDocumentInOrg(idOfSending, session.organizationId, memberReader(session.userId)))
    if (madeBefore) return { kind: 'unchanged', documentId: madeBefore.id, filename: madeBefore.filename }
    const destination = await destinationFor(session, input, stored.contentHash, request)
    if (destination.kind !== 'new' && destination.kind !== 'replace') return destination
    if (destination.kind === 'replace') await keepTitleBlockBeforeReplacing(session, destination.holder.id, input.file, input.olderRevision)
    const superseded = destination.kind === 'replace'
    const documentId = superseded ? destination.holder.id : (idOfSending ?? crypto.randomUUID())
    const filename = superseded ? destination.holder.filename : destination.filename

    await writeRow(session, input, stored, { superseded, documentId, filename })
    return { kind: 'stored', documentId, filename, replaced: superseded }
  })
}

function rowMetadataOf(input: PlaceUploadInput, contentHash: string) {
  const noted = { ...input.metadata, ...(input.mailReleased ? { [MAIL_RELEASED_HASH_KEY]: contentHash } : {}) }
  const metadata = {
    ...(Object.keys(noted).length > 0 && { ...noted, ingestContentHash: contentHash }),
    ...deliveryOf(input.arrivedAs === undefined ? input.file : { name: input.arrivedAs }, contentHash),
  }
  return Object.keys(metadata).length > 0 ? metadata : null
}

async function writeRow(
  session: AuthorizedSession,
  input: PlaceUploadInput,
  stored: StoredFile,
  placed: { superseded: boolean; documentId: string; filename: string },
): Promise<void> {
  const bytes = {
    fileId: stored.fileId,
    fileSize: stored.fileSize,
    contentType: storedContentType(input.file),
    contentHash: stored.contentHash,
    folderId: input.folderId ?? null,
    createdBy: session.userId,
    uploadBatchId: input.uploadBatchId,
    metadata: rowMetadataOf(input, stored.contentHash),
  }
  if (placed.superseded) {
    await replaceDocumentFile(session.organizationId, placed.documentId, bytes)
    publishShelfChanged(session.organizationId, input.shelf)
    return
  }
  await admitDocument({
    id: placed.documentId,
    ...shelfOwner(input.shelf, session.organizationId),
    ...bytes,
    filename: placed.filename,
    collectionName: input.collectionName,
    originPath: input.originPath,
    status: 'uploaded',
  })
}

const addsOnly = ({ onConflict, revisionOf }: ShelfUploadInput): boolean => !revisionOf && onConflict !== 'replace' && typeof onConflict !== 'object'

async function prepareUpload(
  session: AuthorizedSession,
  shelf: DocumentShelf,
  input: ShelfUploadInput,
): Promise<PlaceUploadInput> {
  const { file, folderId } = input

  await requireShelfWrite(session, shelf, async () => addsOnly(input) && (await joinOfficePages(session.organizationId, [file], folderId)))
  const shelfCollection = await shelfCollectionName(shelf, session.organizationId)
  if (!shelfCollection) throw new NotFoundError('Project not found')
  const gate = await projectFolderGate(session, shelf, folderId, file.name, shelfCollection)
  const collectionName = gate.collectionName

  let folderPath: string | null = null
  if (folderId) {
    folderPath = await resolveShelfFolderPath(shelf, folderId, session.organizationId)
    if (folderPath === null) {
      throw new NotFoundError(`Folder not found in ${FOLDER_SHELF_NAME[shelf.kind]}`)
    }
  }
  const originPath = sanitizeOriginPath(input.originPath)
  const nameGate = await admitUpload(session, {
    filename: file.name,
    size: file.size,
    copiesStoredFile: !(file instanceof File),
    originPath: normalizeOriginPath(input.originPath),
    folderPath,
    projectId: shelf.kind === 'project' ? shelf.projectId : null,
    screeningRelease: input.screeningRelease === true,
    keepsStoredName: typeof input.onConflict === 'object',
  })
  const uploadBatchId = await acceptedUploadBatchId(session, input.uploadBatchId, shelfOwner(shelf, session.organizationId))
  const filename = documentNameKey(file.name)
  const revision = await resolveRevisionOf(session, input.revisionOf, { shelf, collectionName, folderId, filename })

  const filingChoice = filingChoiceRecord({
    documentType: input.documentType,
    revisionOfId: revision.revisionOf ? input.revisionOf : null,
    mailThread: input.mailThread,
    mailOrigin: input.mailThread ? null : input.mailOrigin,
  })

  return {
    shelf,
    collectionName,
    filename,
    folderId,
    originPath,
    file,
    arrivedAs: input.arrivedAs,
    metadata: filingChoice ? { [FILING_CHOICE_METADATA_KEY]: filingChoice } : null,
    uploadBatchId,
    revisionOfId: revision.revisionOf ? (input.revisionOf ?? null) : null,
    revisionOfIgnored: revision.ignored,
    onConflict: input.onConflict,
    uploadKey: input.uploadKey ?? null,
    olderRevision: input.olderRevision ?? 'accept',
    screeningOverridden: nameGate.overridden,
    mailReleased: input.mailRelease === true && shelf.kind === 'project' && isFiledMail(filename),
  }
}

interface FolderGate {
  collectionName: string
}

async function projectFolderGate(
  session: AuthorizedSession,
  shelf: DocumentShelf,
  folderId: string | null,
  fileName: string,
  shelfCollection: string,
): Promise<FolderGate> {
  if (shelf.kind !== 'project') return { collectionName: shelfCollection }
  const access = await getProjectFolderAccess(session, shelf.projectId, shelfCollection)
  if (!access.isVisible(folderId)) throw new NotFoundError('Folder not found in project')
  if (access.levelOf(folderId) !== 'write') throw folderReadOnlyError()
  const collectionName = access.collectionFor(folderId)
  assertIfcMayBeFiledIn(fileName, collectionName, shelfCollection)
  return { collectionName }
}

export interface UploadDocumentInput extends Omit<ShelfUploadInput, 'beforeDispatch'> {
  projectId: string
}

export function uploadDocument(session: AuthorizedSession, input: UploadDocumentInput, request: Request): Promise<UploadDocumentResult> {
  return uploadToShelf(session, projectShelf(input.projectId), input, request)
}

export async function uploadToShelf(
  session: AuthorizedSession,
  shelf: DocumentShelf,
  input: ShelfUploadInput,
  request?: Request,
): Promise<UploadDocumentResult> {
  const upload = await prepareUpload(session, shelf, input)
  const ignored = upload.revisionOfIgnored ? { revisionOfIgnored: upload.revisionOfIgnored } : {}

  const placed = (await skippedBeforeStoring(session, upload)) ?? (await storeAndPlace(session, shelf, upload, request))
  if (placed.kind !== 'stored') {
    const left = { documentId: placed.documentId, status: await answeredStatusOf(session, placed.documentId), filename: placed.filename }
    return placed.kind === 'unchanged'
      ? { ...left, unchanged: true, ...ignored }
      : { ...left, skipped: true, existingDocumentId: placed.documentId }
  }
  const { documentId, filename, stored } = placed

  const version = await recordUploadedVersionOrForget(session, documentId, request, {
    fileId: stored.fileId,
    contentType: storedContentType(upload.file),
    fileSize: stored.fileSize,
    contentHash: stored.contentHash,
    originConversationId: input.originConversationId ?? null,
    automatic: input.automatic,
    writtenBy: upload.file instanceof File ? undefined : upload.file.writtenBy,
  })

  if (placed.replaced) {
    const { showReplacedPage } = await import('@/lib/pages/replace-page')
    await bestEffort(`showing the new version of page ${documentId}`, () => showReplacedPage(session, documentId, request))
  }

  await input.beforeDispatch?.(documentId)
  await declareDocuments(session.organizationId, [documentId], { priority: input.priority === 'bulk' ? 'bulk' : 'normal' }).catch(
    leftToTheSweep(documentId),
  )

  if (shelf.kind === 'project') {
    const { lookSoon } = await import('@/lib/file-server/recognise')
    lookSoon(session, shelf.projectId, documentId)
  }

  announceDocumentUploaded(session.organizationId, session.userId, {
    source: input.priority === 'bulk' ? 'mail' : 'web',
    filename,
    documentId,
    uploadId: upload.uploadBatchId,
    replaced: placed.replaced,
    shelf: uploadShelfOf(shelf.kind),
  })

  await uploadAuditEvent(session, shelf, request, {
    documentId,
    filename,
    fileSize: stored.fileSize,
    collectionName: upload.collectionName,
    folderId: upload.folderId,
    replaced: placed.replaced,
    revisionOf: upload.revisionOfId,
    revisionOfIgnored: upload.revisionOfIgnored,
  })
  await auditScreeningOverride(
    session,
    {
      documentId,
      projectId: shelf.kind === 'project' ? shelf.projectId : null,
      folderId: upload.folderId,
      filename: shelf.kind === 'personal' ? '' : filename,
      overridden: upload.screeningOverridden,
    },
    request,
  )
  if (upload.mailReleased && shelf.kind === 'project') {
    await auditMailRelease(session, { documentId, projectId: shelf.projectId, folderId: upload.folderId, filename }, request)
  }

  const staleDraft = placed.replaced ? await openDraftLeftBehind(session, documentId) : null
  return {
    documentId,
    status: await answeredStatusOf(session, documentId),
    filename,
    versionId: version.id,
    ...(placed.replaced ? { replaced: true as const } : {}),
    ...ignored,
    ...(staleDraft ? { staleDraft } : {}),
  }
}

async function openDraftLeftBehind(
  session: AuthorizedSession,
  documentId: string,
): Promise<{ versionId: string; versionNumber: number } | null> {
  const open = await findOpenVersion(documentId, session.organizationId)
  return open ? { versionId: open.id, versionNumber: open.versionNumber } : null
}

type StoredAndPlaced = LeftAlone | (Extract<Placed, { kind: 'stored' }> & { stored: StoredFile })

async function storeAndPlace(
  session: AuthorizedSession,
  shelf: DocumentShelf,
  upload: PlaceUploadInput,
  request: Request | undefined,
): Promise<StoredAndPlaced> {
  const stored = await storeSource(session, shelf, upload.file)
  try {
    const placed = await placeUpload(session, upload, stored, request)
    if (placed.kind === 'stored') return { ...placed, stored }
    await forgetFile(session.organizationId, stored.fileId)
    return placed
  } catch (error) {
    await forgetFile(session.organizationId, stored.fileId)
    throw error
  }
}
