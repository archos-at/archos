import { admitHandOver } from '@/lib/agent-api/acting-session'
import { documentShelf } from '@/lib/documents/shelf'
import { publishShelfChanged } from '@/lib/documents/shelf-live'
import 'server-only'
import { ConflictError, NotFoundError } from '@/lib/api/errors'
import { markingIsInBytes, type AiProvenanceMarking } from '@/lib/ai-provenance'
import type { AuthorizedSession } from '@/lib/auth/types'
import { recordAuditEvent } from '@/lib/audit/service'
import { filedInOf } from '@/lib/audit/document-names'
import { requireProjectAccess } from '@/lib/authz/projects'
import { placementCollectionFor } from '@/lib/authz/folder-access'
import { findConversationInOrg } from '@/lib/conversations/repository'
import { withSystemReader } from '@/lib/db/tenant-context'
import { admitRestrictedUse } from '@/lib/conversations/restricted-use'
import { findProjectCollectionName } from '@/lib/projects/repository'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import type { Document } from '@/lib/db/schema/documents'
import { getOrganizationDisplayName } from '@/lib/organizations/service'
import { files } from '@/lib/files/client'
import { forgetFile, storeFile } from '@/lib/storage/admission'
import { recordDocumentAccess } from '@/lib/download-log/service'
import { getAccessibleDocument } from './access'
import { deliveredFilename } from './agent-namespace'
import { contentDisposition } from './content-disposition'
import { servesVersionInline } from './inline-version-types'
import { answered } from './file-answers'
import { fileOf } from './file-of'
import { readNewestFile } from './read-newest-file'
import { AGENT_DOCUMENT_MEDIA_TYPE, renderAgentDocumentMarkdown } from './agent-document-markdown'
import { resolveDocumentBranding, type DocumentBranding } from './branding'
import { contentDigest } from './content-digest'
import { declareOrLeaveToReconcile } from './declare-changed'
import { documentDisplayName } from './display-name'
import {
  generatedDocumentMarking,
  UnmarkedRenderingError,
  type GeneratedDocumentProducer,
  type GeneratedRendering,
} from './generated'
import type { DocumentVersionState } from './lifecycle-types'
import { findDocumentInOrg, markDocumentNotIndexed } from './repository'
import {
  hasPassedScreening,
  SCREENED_ONLY,
  screenedHashAtWrite,
  versionBytesPassedScreening,
  type BytesSupplier,
} from '@/lib/documents/document-reader'
import { maySeeHeld } from '@/lib/upload-screening/quarantine-reviewers'
import {
  findDocumentVersion,
  findDocumentVersionInOrg,
  setDocumentLifecycle,
  swapVersionContent,
  type SwapVersionContentOutcome,
} from './version-repository'

export function versionMirrorsItem(document: Document, version: DocumentVersion): boolean {
  if (document.publishedVersionId) return document.publishedVersionId === version.id
  return version.versionNumber === 1
}

type VersionRenderer = (
  body: string,
  marking: AiProvenanceMarking,
  branding: DocumentBranding,
) => GeneratedRendering

const PRODUCER_RENDERERS: Partial<Record<GeneratedDocumentProducer, VersionRenderer>> = {
  agent_document: renderAgentDocumentMarkdown,
}

export interface RenderedVersionBytes {
  bytes: Buffer
  contentType: string
  contentHash: string
}

export async function renderVersionBytes(
  document: Document,
  version: DocumentVersion,
  content: string,
  stage: { filed: boolean } = { filed: false },
): Promise<RenderedVersionBytes> {
  if (document.authoredBy !== 'user' && document.authoredByProducer === 'agent_file') {
    throw new ConflictError('This draft is a file the agent made; replace it with update_file, not with text', {
      producer: document.authoredByProducer,
    })
  }
  const renderer =
    document.authoredBy === 'user'
      ? undefined
      : PRODUCER_RENDERERS[document.authoredByProducer as GeneratedDocumentProducer]

  if (!renderer) {
    const bytes = Buffer.from(content, 'utf8')
    return {
      bytes,
      contentType: version.contentType ?? 'text/markdown',
      contentHash: contentDigest(bytes),
    }
  }

  const producer = document.authoredByProducer as GeneratedDocumentProducer
  const marking = generatedDocumentMarking(producer, document.authoredByRef ?? document.id)
  const organizationName = await getOrganizationDisplayName(document.organizationId)
  const branding = await resolveDocumentBranding({
    organizationId: document.organizationId,
    organizationName,
    filed: stage.filed,
  })
  const rendered = renderer(content, marking, branding)
  if (!markingIsInBytes(rendered.bytes, marking)) {
    throw new UnmarkedRenderingError(producer, rendered.contentType)
  }
  const bytes = Buffer.from(rendered.bytes)
  return {
    bytes,
    contentType: rendered.contentType || AGENT_DOCUMENT_MEDIA_TYPE,
    contentHash: contentDigest(bytes),
  }
}

export function bytesReleasedByRewriting(document: Document, version: DocumentVersion): number {
  const sharesPublishedFile = version.fileId === document.fileId && !versionMirrorsItem(document, version)
  return sharesPublishedFile ? 0 : (version.fileSize ?? 0)
}

export interface WriteVersionContentInput {
  organizationId: string
  document: Document
  version: DocumentVersion
  rendered: RenderedVersionBytes
  supplier: BytesSupplier
  writer: string
  stamp: Record<string, unknown>
}

export async function writeVersionContent(input: WriteVersionContentInput): Promise<DocumentVersion> {
  const { organizationId, document, version, rendered } = input
  const stored = await storeFile(
    organizationId,
    document,
    { body: rendered.bytes, contentType: rendered.contentType },
    { releasedBytes: bytesReleasedByRewriting(document, version) },
  )

  let outcome: SwapVersionContentOutcome
  try {
    outcome = await swapVersionContent({
      versionId: version.id,
      documentId: document.id,
      organizationId,
      expected: { state: version.state, fileId: version.fileId, contentHash: version.contentHash },
      patch: {
        ...input.stamp,
        fileId: stored.fileId,
        contentType: rendered.contentType,
        fileSize: stored.fileSize,
        contentHash: stored.contentHash,
        screenedHash: screenedHashAtWrite(document, input.supplier, stored.contentHash),
      },
      mirrorsItem: versionMirrorsItem(document, version),
      itemUploadedBy: input.supplier === 'person' ? input.writer : null,
    })
  } catch (error) {
    await forgetFile(organizationId, stored.fileId)
    throw error
  }

  if (!outcome.ok) {
    await forgetFile(organizationId, stored.fileId)
    throw new ConflictError('The version changed while you were writing', {
      contentHash: version.contentHash,
    })
  }
  if (outcome.previousFileUnnamed && version.fileId) await forgetFile(organizationId, version.fileId)
  publishShelfChanged(organizationId, documentShelf(document))
  return outcome.version
}

async function storedBytes(organizationId: string, version: Pick<DocumentVersion, 'fileId'>): Promise<Response> {
  return answered(files.bytes(organizationId, fileOf(version)))
}

type VersionScreening = Pick<DocumentVersion, 'state' | 'contentHash' | 'screenedHash'>

export async function mayReceiveVersionBytes(
  session: AuthorizedSession,
  document: Document,
  version: VersionScreening,
): Promise<boolean> {
  if (versionBytesPassedScreening(document, version)) return true
  return maySeeHeld(session, document)
}

export async function versionBytesReadableBy(
  session: AuthorizedSession,
  document: Document,
  versions: readonly (VersionScreening & Pick<DocumentVersion, 'id'>)[],
): Promise<(version: VersionScreening) => boolean> {
  const judged = (version: VersionScreening) => versionBytesPassedScreening(document, version)
  if (versions.every(judged)) return judged
  const seesHeld = await maySeeHeld(session, document)
  return (version) => seesHeld || judged(version)
}

async function fetchVersionText(
  session: AuthorizedSession,
  documentId: string,
  versionId: string,
  { forModel = false }: { forModel?: boolean } = {},
): Promise<{ document: Document; text: string }> {
  const document = await getAccessibleDocument(session, documentId, 'read')
  if (forModel && !hasPassedScreening(document)) throw new NotFoundError('Version not found')
  const readableVersion = async (): Promise<DocumentVersion> => {
    const version = await findDocumentVersion(versionId, documentId, session.organizationId)
    if (!version) throw new NotFoundError('Version not found')
    const passed = forModel
      ? versionBytesPassedScreening(document, version)
      : await mayReceiveVersionBytes(session, document, version)
    if (!passed) throw new NotFoundError('Version not found')
    return version
  }
  const text = await readNewestFile(readableVersion, async (version) => (await storedBytes(session.organizationId, version)).text())
  return { document, text }
}

export async function readVersionContent(
  session: AuthorizedSession,
  documentId: string,
  versionId: string,
): Promise<string> {
  const { document, text } = await fetchVersionText(session, documentId, versionId)
  await recordDocumentAccess(session, document, 'version', { versionId })
  return text
}

const TIMELINE_BYTES_STATES: ReadonlySet<DocumentVersionState> = new Set(['published', 'superseded'])

export async function streamVersionFile(
  session: AuthorizedSession,
  documentId: string,
  versionId: string,
  { download = false }: { download?: boolean } = {},
): Promise<Response> {
  const document = await getAccessibleDocument(session, documentId, 'read')
  const version = await findDocumentVersion(versionId, documentId, session.organizationId)
  if (!version || !TIMELINE_BYTES_STATES.has(version.state)) throw new NotFoundError('Version not found')
  if (!(await mayReceiveVersionBytes(session, document, version))) throw new NotFoundError('Version not found')

  const stored = await storedBytes(session.organizationId, version)
  admitHandOver(deliveredFilename(document.filename), stored)
  await recordDocumentAccess(session, document, 'version', { versionId })

  const contentType = version.contentType ?? document.contentType ?? ''
  const servedInline = servesVersionInline(contentType)
  const inline = !download && servedInline
  return new Response(stored.body, {
    status: 200,
    headers: {
      'Content-Type': servedInline ? contentType : 'application/octet-stream',
      'Content-Disposition': contentDisposition(inline ? 'inline' : 'attachment', deliveredFilename(document.filename)),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=300',
      ...(inline ? { 'X-Frame-Options': 'SAMEORIGIN', 'Content-Security-Policy': "frame-ancestors 'self'" } : {}),
    },
  })
}

export async function readVersionTextForTask(
  session: AuthorizedSession,
  documentId: string,
  versionId: string,
): Promise<string> {
  return (await fetchVersionText(session, documentId, versionId, { forModel: true })).text
}

export interface ServiceReader {
  askerUserId: string | null
  answerMessageId: string | null
}

export async function admitSubjectRead(
  document: Document,
  organizationId: string,
  conversationId: string,
  { askerUserId, answerMessageId }: ServiceReader,
): Promise<boolean> {
  if (!document.projectId || !document.folderId) return false
  const projectCollection = await findProjectCollectionName(document.projectId, organizationId)
  if (!projectCollection) return false
  const collection = await placementCollectionFor(
    organizationId,
    document.projectId,
    projectCollection,
    document.folderId,
  )
  if (collection === projectCollection) return false
  if (!askerUserId) throw new NotFoundError('Version not found')
  const admission = await admitRestrictedUse(
    { organizationId, conversationId, userId: askerUserId, projectId: document.projectId, answerMessageId },
    [collection],
  )
  if (admission.refused.length > 0) throw new NotFoundError('Version not found')
  return admission.admitted.length > 0
}

export async function readVersionForService(
  versionId: string,
  organizationId: string,
  conversationId: string,
  reader: ServiceReader = { askerUserId: null, answerMessageId: null },
): Promise<{
  documentId: string
  versionId: string
  versionNumber: number
  state: DocumentVersionState
  contentHash: string | null
  contentType: string | null
  filename: string
  displayName: string
  content: string
  drewOnRestrictedFolder: boolean
}> {
  const version = await findDocumentVersionInOrg(versionId, organizationId)
  if (!version) throw new NotFoundError('Version not found')
  const conversation = reader.askerUserId
    ? await findConversationInOrg(conversationId, organizationId)
    : await withSystemReader(organizationId, 'agent-host', () => findConversationInOrg(conversationId, organizationId))
  if (
    !conversation ||
    conversation.subjectResourceType !== 'document' ||
    conversation.subjectResourceId !== version.documentId
  ) {
    throw new NotFoundError('Version not found')
  }
  const document = await findDocumentInOrg(version.documentId, organizationId, SCREENED_ONLY)
  if (!document || !versionBytesPassedScreening(document, version)) throw new NotFoundError('Version not found')
  const drewOnRestrictedFolder = await admitSubjectRead(document, organizationId, conversationId, reader)
  return {
    documentId: version.documentId,
    versionId: version.id,
    versionNumber: version.versionNumber,
    state: version.state,
    contentHash: version.contentHash,
    contentType: version.contentType,
    filename: document.filename,
    displayName: documentDisplayName(document),
    content: await (await storedBytes(organizationId, version)).text(),
    drewOnRestrictedFolder,
  }
}

export async function archiveDocument(
  session: AuthorizedSession,
  documentId: string,
  request?: Request,
): Promise<{ documentId: string; lifecycle: 'archived' }> {
  const document = await getAccessibleDocument(session, documentId, 'write')
  if (document.projectId) {
    await requireProjectAccess(session, document.projectId, ['project:documents:write', 'project:edit'])
  }
  await setDocumentLifecycle(documentId, session.organizationId, 'archived')
  publishShelfChanged(session.organizationId, documentShelf(document))
  await declareOrLeaveToReconcile(session.organizationId, [documentId], 'archive')
  await markDocumentNotIndexed(documentId, session.organizationId)
  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'document.archived',
    targetType: 'document',
    targetId: documentId,
    filedIn: filedInOf(document),
    metadata: {
      projectId: document.projectId ?? '',
      filename: document.filename.slice(0, 200),
      collectionName: document.collectionName,
    },
    request,
  })
  return { documentId, lifecycle: 'archived' }
}
