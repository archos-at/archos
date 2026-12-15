import { documentShelf } from '@/lib/documents/shelf'
import { publishShelfChanged } from '@/lib/documents/shelf-live'
import 'server-only'
import { ConflictError, NotFoundError } from '@/lib/api/errors'
import { fileOf } from './file-of'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import {
  AGENT_REFUSAL_LOCALE,
  confinementRefusal,
  folderRestrictsReading,
  requireMayFileFrom,
  type ConversationOrigin,
} from '@/lib/conversations/restricted-egress'
import { findProjectInOrg } from '@/lib/projects/repository'
import { getAccessibleDocument } from './access'
import { hasPassedScreening, internalRead } from '@/lib/documents/document-reader'
import { findDocumentInOrg } from './repository'
import { DocumentDeletedError } from './unique-conflicts'
import { files } from '../files/client'
import { renderVersionBytes, writeVersionContent, type RenderedVersionBytes } from './version-content'
import type { Document } from '@/lib/db/schema/documents'
import { DOCUMENT_VERSION_TRANSITIONS, findDocumentVersionTransition, type DocumentVersionOp } from './lifecycle-types'
import { assertDraftMayBecomeCurrent } from './stale-draft'
import { transitionPosition } from './version-standing'
import { runEffects, type TransitionInput } from './version-effects'
import {
  assertAgentOwnWork,
  assertGuards,
  assertReviewGuards,
  requireTransitionPermission,
  reviewRoundFor,
  stampFor,
} from './version-transition-rules'
import { createDocumentVersion, forkDraftVersion } from './version-creation'
import {
  compareAndSwapVersionState,
  findDocumentVersion,
  latestRoundOf,
  nextVersionNumber,
  promoteVersionToPublished,
  type DocumentVersionSummary,
} from './version-repository'

export { toDocumentVersionView } from './version-view'
export type { CreateVersionInput } from './version-creation'
export { redispatchPublishedVersion } from './version-ingest'
export {
  getDocumentVersionView,
  listDocumentVersionViews,
  listReviewQueueViews,
  summarizeDocumentVersions,
} from './version-queries'

async function openRoundOf(version: DocumentVersion, organizationId: string) {
  const latest = await latestRoundOf(version.id, organizationId)
  return latest?.outcome === 'requested' ? latest : null
}

function noTransition(version: DocumentVersion, op: DocumentVersionOp, roundOpen: boolean): ConflictError {
  if (roundOpen && (op === 'update' || op === 'replace_file' || op === 'discard' || op === 'submit')) {
    return new ConflictError('This draft is in review; withdraw it first to change it', {
      state: version.state,
      op,
      reason: 'in-review',
      next: 'withdraw',
    })
  }
  return new ConflictError(`Cannot ${op} a version that is ${version.state}`, { state: version.state, op })
}

export async function transitionDocumentVersion(
  session: AuthorizedSession,
  documentId: string,
  versionId: string,
  op: DocumentVersionOp,
  input: TransitionInput = {},
): Promise<DocumentVersion> {
  const document = await getAccessibleDocument(session, documentId, 'write')
  const version = await findDocumentVersion(versionId, documentId, session.organizationId)
  if (!version) throw new NotFoundError('Version not found')

  const openRound = await openRoundOf(version, session.organizationId)
  const position = transitionPosition(version.state, openRound !== null)
  const transition = findDocumentVersionTransition(position.from, position.round, op)
  if (!transition) throw noTransition(version, op, position.round === 'open')

  assertGuards(version, openRound, transition, input)
  await requireTransitionPermission(session, document, transition)
  if (transition.effects.includes('openReviewInbox') && !hasPassedScreening(document)) {
    throw new ConflictError('The document has not passed screening yet', { op, reason: 'held' })
  }
  const review = await assertReviewGuards(session, document, version, openRound, transition, input)
  if (input.delegateRevision === true && transition.effects.includes('openRevisionTask')) {
    if (await folderRestrictsReading(session.organizationId, document.projectId, document.folderId)) {
      throw confinementRefusal('revision', input.locale ?? AGENT_REFUSAL_LOCALE)
    }
  }
  const currentness = await assertDraftMayBecomeCurrent(session, document, version, transition, input)
  const effectInput: TransitionInput = {
    ...input,
    ...(review.reviewers ? { reviewerUserIds: review.reviewers } : {}),
    selfReview: review.selfReview,
  }

  const stamp = {
    ...stampFor(transition, session, effectInput, new Date()),
    ...(currentness.baseVersionId !== undefined ? { baseVersionId: currentness.baseVersionId } : {}),
  }
  const round = reviewRoundFor(transition, session, effectInput)
  const expected = { state: version.state, round: position.round }
  const promoted = transition.promotes
    ? await promoteVersionToPublished(
        versionId,
        documentId,
        session.organizationId,
        expected,
        stamp,
        round,
        currentness.expectedCurrentVersionId,
      )
    : null
  const swapped = transition.promotes
    ? (promoted?.version ?? null)
    : await compareAndSwapVersionState(versionId, session.organizationId, expected, stamp, round)
  if (!swapped) {
    throw new ConflictError('The version changed while you were deciding', { op })
  }
  publishShelfChanged(session.organizationId, documentShelf(document))

  await runEffects({
    session,
    document,
    version: swapped,
    previous: promoted?.superseded[0] ?? null,
    transition,
    input: effectInput,
  })
  return swapped
}

export interface ReplaceVersionOptions {
  request?: Request
  actingHuman?: boolean
  op?: Extract<DocumentVersionOp, 'update' | 'replace_file'>
  origin?: ConversationOrigin
  agentOwnOnly?: true
  versionFields?: { changeNote: string | null }
}

type VersionBytesRenderer = (document: Document, version: DocumentVersion) => Promise<RenderedVersionBytes>

export async function replaceVersionContent(
  session: AuthorizedSession,
  documentId: string,
  versionId: string,
  content: string,
  ifMatch: string | null | undefined,
  options: ReplaceVersionOptions = {},
): Promise<DocumentVersion> {
  return replaceVersionFile(session, documentId, versionId, ifMatch, options, (document, version) =>
    renderVersionBytes(document, version, content),
  )
}

export async function replaceVersionFile(
  session: AuthorizedSession,
  documentId: string,
  versionId: string,
  ifMatch: string | null | undefined,
  options: ReplaceVersionOptions,
  render: VersionBytesRenderer,
): Promise<DocumentVersion> {
  const document = await getAccessibleDocument(session, documentId, 'write')
  const version = await findDocumentVersion(versionId, documentId, session.organizationId)
  if (!version) throw new NotFoundError('Version not found')

  const op = options.op ?? 'update'
  const openRound = await openRoundOf(version, session.organizationId)
  const position = transitionPosition(version.state, openRound !== null)
  const transition = findDocumentVersionTransition(position.from, position.round, op)
  if (!transition) throw noTransition(version, op, position.round === 'open')
  const conversationId = options.origin?.conversationId ?? null
  if (options.agentOwnOnly) assertAgentOwnWork(version, openRound, transition, conversationId)
  assertGuards(version, openRound, transition, { ifMatch, actingHuman: options.actingHuman, conversationId })
  await requireTransitionPermission(session, document, transition)
  if (options.origin) {
    const project = document.projectId ? await findProjectInOrg(document.projectId, session.organizationId) : null
    await requireMayFileFrom(options.origin, {
      organizationId: session.organizationId,
      projectId: project ? project.id : null,
      projectCollection: project?.collectionName ?? document.collectionName,
      folderId: document.folderId,
    })
  }

  const rendered = await render(document, version)
  const swapped = await writeVersionContent({
    organizationId: session.organizationId,
    document,
    version,
    rendered,
    stamp: {
      ...stampFor(transition, session, {}, new Date()),
      ...(options.versionFields ?? {}),
      ...(options.origin?.conversationId ? { originConversationId: options.origin.conversationId } : {}),
    },
  })

  await runEffects({
    session,
    document,
    version: swapped,
    previous: null,
    transition,
    input: { request: options.request, actingHuman: options.actingHuman },
  })
  return swapped
}

export async function recordUploadedVersion(
  session: AuthorizedSession,
  documentId: string,
  request?: Request,
  stored?: UploadedBytes,
): Promise<DocumentVersion | null> {
  const document = await findDocumentInOrg(documentId, session.organizationId, internalRead('just-written'))
  if (!document) return null
  const bytes = stored ?? document
  try {
    return await createDocumentVersion(session, {
      document,
      op: 'upload',
      fileId: fileOf(bytes),
      contentType: bytes.contentType,
      fileSize: bytes.fileSize,
      contentHash: bytes.contentHash,
      originConversationId: stored?.originConversationId ?? null,
      request,
    })
  } catch (error) {
    if (error instanceof DocumentDeletedError) return null
    throw error
  }
}

type UploadedBytes = Pick<DocumentVersion, 'contentType' | 'fileSize' | 'contentHash'> & {
  fileId: string
  originConversationId?: string | null
}

export async function recordUploadedVersionOrDiscard(
  session: AuthorizedSession,
  documentId: string,
  request: Request | undefined,
  stored: UploadedBytes,
): Promise<DocumentVersion> {
  const version = await recordUploadedVersion(session, documentId, request, stored)
  if (version) return version
  await files.forgetFile(session.organizationId, stored.fileId)
  throw new DocumentDeletedError(documentId)
}

export { nextVersionNumber }
export { createDocumentVersion, forkDraftVersion }
export type { TransitionInput }
export { DOCUMENT_VERSION_TRANSITIONS }
export type { DocumentVersionSummary }
