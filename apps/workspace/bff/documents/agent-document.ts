import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { NotFoundError } from '@/lib/api/errors'
import { fileOf } from './file-of'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import type { Document } from '@/lib/db/schema/documents'
import { getOrganizationDisplayName } from '@/lib/organizations/service'
import { AGENT_DOCUMENT_MEDIA_TYPE, renderAgentDocumentMarkdown } from './agent-document-markdown'
import { resolveDocumentBranding } from './branding'
import { contentDigest } from './content-digest'
import { fileGeneratedDocument, type FiledGeneratedDocument } from './generated'
import { AGENT_REFUSAL_LOCALE, type FilingRelease } from '@/lib/conversations/restricted-egress'
import type { Locale } from '@/i18n/config'
import { createDocumentVersion } from './version-creation'
import { findDocumentInOrg } from './repository'
import { internalRead, type BytesSupplier } from '@/lib/documents/document-reader'
import { findOpenVersion, findPublishedVersion } from './version-repository'

export { AGENT_DOCUMENT_MEDIA_TYPE, renderAgentDocumentMarkdown }

export interface FileAgentDocumentDraftInput {
  op: GeneratedDraftOp
  session: AuthorizedSession
  projectId: string
  ref: string
  title: string
  content: string
  folderId?: string | null
  request?: Request
  actingHuman?: boolean
  originConversationId?: string | null
  locale?: Locale
  release?: FilingRelease
}

export interface FiledAgentDocumentDraft {
  documentId: string
  version: DocumentVersion
  alreadyFiled: boolean
  folderId: string | null
}

export async function fileAgentDocumentDraft(
  input: FileAgentDocumentDraftInput,
): Promise<FiledAgentDocumentDraft> {
  const organizationName = await getOrganizationDisplayName(input.session.organizationId)
  const branding = await resolveDocumentBranding({
    organizationId: input.session.organizationId,
    organizationName,
    filed: input.op === 'file',
  })

  const filed = await fileGeneratedDocument({
    session: input.session,
    projectId: input.projectId,
    producer: 'agent_document',
    ref: input.ref,
    title: input.title,
    folderId: input.folderId,
    request: input.request,
    render: ({ marking }) => renderAgentDocumentMarkdown(input.content, marking, branding),
    origin: {
      conversationId: input.originConversationId ?? null,
      locale: input.locale ?? AGENT_REFUSAL_LOCALE,
      release: input.release,
    },
  })

  return recordGeneratedDraft(input, filed, contentDigest(new TextEncoder().encode(input.content)))
}

export type GeneratedDraftOp = 'file' | 'create'

export interface GeneratedDraftContext {
  op: GeneratedDraftOp
  session: AuthorizedSession
  request?: Request
  actingHuman?: boolean
  originConversationId?: string | null
}

function suppliedOnTheRow(document: Pick<Document, 'contentHash' | 'screenedHash'>): BytesSupplier {
  return document.contentHash !== null && document.screenedHash === document.contentHash ? 'agent' : 'person'
}

export async function recordGeneratedDraft(
  input: GeneratedDraftContext,
  filed: FiledGeneratedDocument,
  fallbackHash: string,
): Promise<FiledAgentDocumentDraft> {
  const document = await findDocumentInOrg(filed.documentId, input.session.organizationId, internalRead('just-written'))
  if (!document) throw new NotFoundError('Document not found')

  if (filed.alreadyFiled) {
    const existing =
      (await findOpenVersion(document.id, input.session.organizationId)) ??
      (await findPublishedVersion(document.id, input.session.organizationId))
    if (existing) return { documentId: document.id, version: existing, alreadyFiled: true, folderId: document.folderId }
  }

  const version = await createDocumentVersion(input.session, {
    document,
    op: input.op,
    supplier: filed.alreadyFiled ? suppliedOnTheRow(document) : 'agent',
    fileId: fileOf(document),
    contentType: document.contentType,
    fileSize: document.fileSize,
    contentHash: document.contentHash ?? fallbackHash,
    request: input.request,
    actingHuman: input.actingHuman,
    originConversationId: input.originConversationId,
  })
  return { documentId: document.id, version, alreadyFiled: false, folderId: document.folderId }
}
