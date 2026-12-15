import 'server-only'
import { ForbiddenError, UnauthorizedError, isApiError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { findConversationInOrg, findConversationTenancy } from '@/lib/conversations/repository'
import { getAccessibleDocument } from '@/lib/documents/access'
import { findDocumentVersion } from '@/lib/documents/version-repository'
import { personalShelfCollectionName } from '@/lib/personal-shelf/collection'
import { findProjectCollectionName } from '@/lib/projects/repository'
import type { VerifiedRequestContext } from '@/lib/request-context'
import { resolveConversationContext } from './resolve'
import type { ConversationContext } from './types'
import { z } from 'zod'
import { decisionOf, signDecision, type ConversationDecision, type TurnFocus, type TurnFocusRequest } from './wire'

export interface TurnDecisionResponse {
  decision: string
  signature: string
  body: ConversationDecision
}

export class DecisionLeavesItsSideError extends ForbiddenError {
  constructor() {
    super('This turn would draw on another side than its chat.')
    this.name = 'DecisionLeavesItsSideError'
  }
}

async function assertStaysOnItsSide(body: ConversationDecision): Promise<void> {
  if (!body.conversationId) return
  const row = await findConversationTenancy(body.conversationId)
  if (!row || row.organizationId !== body.organizationId) return
  const projectShelves = body.may.shelves.filter((entry) => entry.shelf === 'project').map((entry) => entry.collection)
  if (row.projectId === null) {
    const ownPersonalShelf = personalShelfCollectionName(body.organizationId, body.userId)
    const restricted = body.may.restrictedCollections.filter((collection) => collection !== ownPersonalShelf)
    if (projectShelves.length > 0 || restricted.length > 0) throw new DecisionLeavesItsSideError()
    return
  }
  const own = (await findProjectCollectionName(row.projectId, body.organizationId)) ?? `proj_${row.projectId}`
  const allowed = new Set([own, ...body.may.restrictedCollections])
  if (projectShelves.some((collection) => !allowed.has(collection))) throw new DecisionLeavesItsSideError()
}

async function subjectDocumentOf(conversationId: string | null, organizationId: string): Promise<string | null> {
  if (!conversationId) return null
  const conversation = await findConversationInOrg(conversationId, organizationId)
  return conversation?.subjectResourceType === 'document' ? (conversation.subjectResourceId ?? null) : null
}

async function isSubject(conversationId: string | null, documentId: string, organizationId: string): Promise<boolean> {
  return (await subjectDocumentOf(conversationId, organizationId)) === documentId
}

async function focusInScope(
  session: AuthorizedSession,
  context: ConversationContext,
  requested: TurnFocusRequest,
): Promise<TurnFocus | null> {
  let document
  try {
    document = await getAccessibleDocument(session, requested.documentId, 'read')
  } catch (error) {
    if (isApiError(error)) return null
    throw error
  }
  const scope = new Set([...context.may.shelves.map((entry) => entry.collection), ...context.may.restrictedCollections])
  if (!scope.has(document.collectionName) && !(await isSubject(context.conversationId, document.id, session.organizationId))) {
    return null
  }
  const versionId = requested.versionId ?? null
  if (versionId && !(await findDocumentVersion(versionId, document.id, session.organizationId))) return null
  return { documentId: document.id, versionId, region: requested.region ?? null }
}

const isGuid = (value: string): boolean => z.guid().safeParse(value).success

export async function decideTurn(
  session: AuthorizedSession,
  envelope: Pick<VerifiedRequestContext, 'organizationId' | 'userId' | 'conversationId' | 'projectId' | 'contextKind'>,
  answerMessageId: string | null,
  now: number = Date.now(),
  focus?: TurnFocusRequest | null,
): Promise<TurnDecisionResponse> {
  const secret = process.env.INTERNAL_API_TOKEN
  if (!secret) throw new UnauthorizedError('No internal token is configured to sign the turn decision')
  const context = await resolveConversationContext(session, {
    conversationId: envelope.conversationId ?? undefined,
    projectId: envelope.projectId ?? undefined,
    kind: envelope.contextKind,
  })
  const decided = decisionOf(context, envelope, answerMessageId, now)
  const asked = focus ? await focusInScope(session, context, focus) : null
  const subject = focus ? null : await subjectDocumentOf(context.conversationId, session.organizationId)
  const turnFocus = asked ?? (subject && isGuid(subject) ? await focusInScope(session, context, { documentId: subject }) : null)
  const body = focus === undefined && !turnFocus ? decided : { ...decided, focus: turnFocus }
  await assertStaysOnItsSide(body)
  const signed = signDecision(body, secret)
  return { decision: signed.header, signature: signed.signature, body }
}
