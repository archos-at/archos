import 'server-only'
import { AGENT_REFUSAL_LOCALE, requireNoPersonalShelfEgress } from '@/lib/conversations/restricted-egress'
import { NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { findConversationInOrg } from '@/lib/conversations/repository'
import { SCREENED_ONLY } from '@/lib/documents/document-reader'
import { findDocumentInOrg } from '@/lib/documents/repository'
import { getAccessibleDocument } from '@/lib/documents/access'
import { admitSubjectRead } from '@/lib/documents/version-content'
import { type AgentRoomOp, agentPeer, publishAsAgent, roomSnapshot } from '@/lib/realtime/document-channel'
import type { VerifiedRequestContext } from '@/lib/request-context'
import { listAnnotationsForAgent } from './service'
import { isOpenItem, isProposedItem, type InternalAnnotationRequest } from './types'
import { PRODUCT_NAME } from '@/lib/brand'

export class NoDocumentSubjectError extends UnprocessableError {
  constructor() {
    super('This conversation is not about a document. Open the document and ask ' + PRODUCT_NAME + ' from there.', {
      reason: 'no-document-subject',
    })
  }
}

const carriesLabel = (request: InternalAnnotationRequest): boolean =>
  (request.op === 'point' || request.op === 'highlight') && Boolean(request.label?.trim())

export interface AgentDocument {
  id: string
  name: string
  projectId: string | null
  personal?: boolean
}

export async function resolveAgentDocument(
  context: VerifiedRequestContext,
  requestedId: string | null,
  answerMessageId: string | null
): Promise<AgentDocument> {
  if (!context.conversationId) throw new NoDocumentSubjectError()
  const conversation = await findConversationInOrg(context.conversationId, context.organizationId)
  const subjectId =
    conversation?.subjectResourceType === 'document' ? (conversation.subjectResourceId ?? null) : null
  const documentId = requestedId ?? subjectId
  if (!documentId) throw new NoDocumentSubjectError()
  const document = await findDocumentInOrg(documentId, context.organizationId, SCREENED_ONLY)
  if (!document) throw new NotFoundError('Document not found')
  if (documentId !== subjectId && !context.collectionScope.includes(document.collectionName)) {
    throw new NotFoundError('Document not found')
  }
  await admitSubjectRead(document, context.organizationId, context.conversationId, {
    askerUserId: context.userId,
    answerMessageId,
  })
  return { id: document.id, name: document.filename, projectId: document.projectId ?? null, personal: document.ownerUserId != null }
}

export type AgentDocumentShelf = 'project' | 'office' | 'session'

const shelfOf = (document: AgentDocument): AgentDocumentShelf =>
  document.projectId ? 'project' : document.personal ? 'session' : 'office'

const named = (document: AgentDocument) => ({
  documentId: document.id,
  documentName: document.name,
  documentProjectId: document.projectId,
  documentShelf: shelfOf(document),
})

interface AgentInRoom {
  organizationId: string
  conversationId: string
  onBehalfOf: string
}

async function readRoom(session: AuthorizedSession, document: AgentDocument, agent: AgentInRoom) {
  const { annotations } = await listAnnotationsForAgent(session, document.id)
  const numbers = new Map(annotations.map((annotation) => [annotation.id, annotation.number]))
  const self = agentPeer(agent.conversationId, agent.onBehalfOf).peerId
  const peers = (await roomSnapshot(document.id, agent.organizationId)).filter((peer) => peer.peerId !== self)
  return {
    ...named(document),
    peers: peers.map((peer) => ({
      name: peer.name,
      kind: peer.kind,
      page: peer.page,
      viewport: peer.viewport,
      selectedMarkNumber: (peer.selected && numbers.get(peer.selected)) ?? null,
      draft: peer.draft,
    })),
    marks: {
      open: annotations.filter(isOpenItem).length,
      proposed: annotations.filter(isProposedItem).length,
    },
  }
}

async function gesture(session: AuthorizedSession, document: AgentDocument, agent: AgentInRoom, ops: AgentRoomOp[]) {
  await getAccessibleDocument(session, document.id, 'read')
  for (const op of ops) {
    await publishAsAgent(document.id, agent.organizationId, agent, op)
  }
  return { ...named(document), ok: true as const }
}

export async function runAgentAnnotationRequest(
  session: AuthorizedSession,
  document: AgentDocument,
  request: InternalAnnotationRequest,
  agent: AgentInRoom
) {
  if (carriesLabel(request) && !document.personal) {
    await requireNoPersonalShelfEgress({ conversationId: agent.conversationId || null, locale: AGENT_REFUSAL_LOCALE }, agent.organizationId)
  }
  const documentId = document.id
  switch (request.op) {
    case 'room':
      return readRoom(session, document, agent)
    case 'point':
      return gesture(session, document, agent, [
        { op: 'presence', state: 'here' },
        { op: 'cursor', cursor: { page: request.page, x: request.x, y: request.y }, label: request.label },
      ])
    case 'highlight': {
      const box = {
        page: request.page,
        x: request.x,
        y: request.y,
        w: Math.min(request.w, 1 - request.x),
        h: Math.min(request.h, 1 - request.y),
      }
      return gesture(session, document, agent, [
        { op: 'presence', state: 'here' },
        { op: 'highlight', box, label: request.label },
      ])
    }
    case 'look': {
      const { page, x, y, w, h } = request
      const box =
        x !== undefined && y !== undefined && w !== undefined && h !== undefined
          ? { page, x, y, w: Math.min(w, 1 - x), h: Math.min(h, 1 - y) }
          : { page, x: 0, y: 0, w: 1, h: 1 }
      return gesture(session, document, agent, [
        { op: 'presence', state: 'here' },
        { op: 'activity', state: 'reading', box },
      ])
    }
    case 'leave':
      return gesture(session, document, agent, [
        { op: 'cursor', cursor: null },
        { op: 'activity', state: 'idle' },
        { op: 'presence', state: 'gone' },
      ])
    case 'list':
      return { ...(await listAnnotationsForAgent(session, documentId)), ...named(document) }
  }
}
