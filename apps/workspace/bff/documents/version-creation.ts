import 'server-only'
import { ConflictError, ForbiddenError } from '@/lib/api/errors'
import { fileOf } from './file-of'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentSubmitActor, DocumentVersion } from '@/lib/db/schema/document-versions'
import type { Document } from '@/lib/db/schema/documents'
import { forgetFile } from '@/lib/storage/admission'
import { getAccessibleDocument } from './access'
import { internalRead, screenedHashAtWrite, type BytesSupplier } from './document-reader'
import { findDocumentInOrg } from './repository'
import { findDocumentVersionTransition, type DocumentVersionOp, type DocumentVersionOrigin } from './lifecycle-types'
import { DocumentDeletedError, OpenVersionExistsError } from './unique-conflicts'
import { runEffects } from './version-effects'
import { requireTransitionPermission } from './version-transition-rules'
import { requireMayWriteFromConversation } from './conversation-write'
import type { ConversationOrigin } from '@/lib/conversations/restricted-egress'
import {
  findOpenVersion,
  findPublishedVersion,
  insertDocumentVersion,
  insertPublishedVersion,
  MAX_CHANGE_NOTE_CHARS,
} from './version-repository'

const ORIGIN_BY_OP: Record<CreateVersionInput['op'], DocumentVersionOrigin> = {
  upload: 'upload',
  file: 'filing',
  create: 'draft',
}

export interface CreateVersionInput {
  document: Document
  op: Extract<DocumentVersionOp, 'upload' | 'file' | 'create'>
  fileId: string
  contentType: string | null
  fileSize: number | null
  contentHash: string | null
  request?: Request
  actingHuman?: boolean
  supplier?: BytesSupplier
  originConversationId?: string | null
  automatic?: { changeNote: string | null }
  writtenBy?: DocumentSubmitActor
}

export async function createDocumentVersion(
  session: AuthorizedSession,
  input: CreateVersionInput,
): Promise<DocumentVersion> {
  const transition = findDocumentVersionTransition(null, 'none', input.op)
  if (!transition) throw new ConflictError(`No transition creates a version by ${input.op}`)
  if (transition.actor === 'human' && input.actingHuman === false) {
    throw new ForbiddenError(`${input.op} is a person's decision`, { op: input.op })
  }
  await requireTransitionPermission(session, input.document, transition)

  const now = new Date()
  const values = {
    organizationId: session.organizationId,
    documentId: input.document.id,
    projectId: input.document.projectId,
    fileId: input.fileId,
    contentType: input.contentType,
    fileSize: input.fileSize,
    contentHash: input.contentHash,
    screenedHash: screenedHashAtWrite(input.document, input.supplier ?? 'person', input.contentHash),
    createdBy: session.userId,
    originConversationId: input.originConversationId ?? null,
    createdByActor: input.writtenBy ?? (input.actingHuman === false ? ('agent' as const) : ('human' as const)),
    createdInConversationId: input.originConversationId ?? null,
    baseVersionId: transition.to === 'draft' ? input.document.publishedVersionId : null,
    origin: ORIGIN_BY_OP[input.op],
    changeNote: input.automatic?.changeNote?.slice(0, MAX_CHANGE_NOTE_CHARS) ?? null,
    ...(transition.to === 'published'
      ? { state: 'published' as const, publishedBy: session.userId, publishedAt: now }
      : { state: transition.to }),
  }

  const promoted = transition.promotes ? await insertPublishedVersion(values) : null
  const version = promoted?.version ?? (await insertDocumentVersion(values))

  await runEffects({
    session,
    document: input.document,
    version,
    previous: promoted?.superseded[0] ?? null,
    transition: input.automatic ? { ...transition, effects: transition.effects.filter((effect) => effect !== 'announceNewRevision') } : transition,
    input: { request: input.request, actingHuman: input.actingHuman },
  })
  return version
}

export type UploadedBytes = Pick<DocumentVersion, 'contentType' | 'fileSize' | 'contentHash'> & {
  fileId: string
  originConversationId?: string | null
  automatic?: CreateVersionInput['automatic']
  writtenBy?: DocumentSubmitActor
}

export async function recordUploadedVersionOrForget(
  session: AuthorizedSession,
  documentId: string,
  request: Request | undefined,
  stored: UploadedBytes,
): Promise<DocumentVersion> {
  const document = await findDocumentInOrg(documentId, session.organizationId, internalRead('just-written'))
  const version = document
    ? await createDocumentVersion(session, {
        document,
        op: 'upload',
        fileId: stored.fileId,
        contentType: stored.contentType,
        fileSize: stored.fileSize,
        contentHash: stored.contentHash,
        originConversationId: stored.originConversationId ?? null,
        automatic: stored.automatic,
        writtenBy: stored.writtenBy,
        request,
      }).catch((error: unknown) => {
        if (error instanceof DocumentDeletedError) return null
        throw error
      })
    : null
  if (version) return version
  await forgetFile(session.organizationId, stored.fileId)
  throw new DocumentDeletedError(documentId)
}

function openVersionConflict(open: DocumentVersion): ConflictError {
  return new ConflictError('This document already has an open version: change that one (`versionId`) instead of starting another', {
    versionId: open.id,
    state: open.state,
  })
}

export interface DraftBirth {
  actingHuman?: boolean
  conversationId?: string | null
  origin?: ConversationOrigin
}

export async function forkDraftVersion(
  session: AuthorizedSession,
  documentId: string,
  request?: Request,
  birth: DraftBirth = {},
): Promise<DocumentVersion> {
  const document = await getAccessibleDocument(session, documentId, 'write')
  const open = await findOpenVersion(documentId, session.organizationId)
  if (open) throw openVersionConflict(open)
  const published = await findPublishedVersion(documentId, session.organizationId)
  const source = published ?? {
    fileId: document.fileId,
    contentType: document.contentType,
    fileSize: document.fileSize,
    contentHash: document.contentHash,
    screenedHash: null,
  }

  const transition = findDocumentVersionTransition(null, 'none', 'create')
  if (!transition) throw new ConflictError('No transition creates a draft')
  await requireTransitionPermission(session, document, transition)
  if (birth.origin) await requireMayWriteFromConversation(session, document, birth.origin)

  const version = await insertDocumentVersion({
    organizationId: session.organizationId,
    documentId,
    projectId: document.projectId,
    state: 'draft',
    origin: 'draft',
    fileId: fileOf(source),
    contentType: source.contentType,
    fileSize: source.fileSize,
    contentHash: source.contentHash,
    screenedHash: source.screenedHash,
    createdBy: session.userId,
    createdByActor: birth.actingHuman === false ? 'agent' : 'human',
    createdInConversationId: birth.conversationId ?? null,
    baseVersionId: published?.id ?? null,
  }).catch(async (error: unknown) => {
    if (!(error instanceof OpenVersionExistsError)) throw error
    const winner = await findOpenVersion(documentId, session.organizationId)
    throw winner ? openVersionConflict(winner) : error
  })

  await runEffects({
    session,
    document,
    version,
    previous: published,
    transition,
    input: { request, actingHuman: birth.actingHuman },
  })
  return version
}
