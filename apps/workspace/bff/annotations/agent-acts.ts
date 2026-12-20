import 'server-only'
import { ApiError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isAgentActsEnabled } from '@/lib/authz/feature-flags'
import { actingReaderIsAgent, actingTurn } from '@/lib/agent-api/acting-session'
import { recordAgentChanges, type AppliedChange, type ChangeOrigin } from '@/lib/changes/service'
import { fieldsOf, markState, replyState } from '@/lib/changes/state'
import { getAccessibleDocument } from '@/lib/documents/access'
import { PRODUCT_NAME } from '@/lib/brand'
import { onAgentWrote } from './attention'
import type { CreateAnnotationBatchRequest } from './batch-wire'
import { findingLinkGroupId } from './mark-values'
import {
  AGENT,
  createAgentAnnotation,
  createAgentAnnotationBatch,
  deleteAnnotation,
  readAnnotation,
  replyToAnnotation,
  updateAnnotationForAsker,
} from './service'
import {
  AGENT_MARK_FIELDS,
  AGENT_UPDATE_FIELDS,
  type AnnotationView,
  type CreateAnnotationRequest,
  type CreateReplyRequest,
  type UpdateAnnotationRequest,
} from './types'

export const AGENT_DIRECT_EDITS_OFF = {
  code: 'AGENT_DIRECT_EDITS_OFF',
  reason: 'agent-direct-edits-off',
} as const

type ActingOp = 'create' | 'update' | 'delete'

export class AgentActsOffError extends ApiError {
  constructor(op: ActingOp) {
    super(
      403,
      AGENT_DIRECT_EDITS_OFF.code,
      'This organization has ' + PRODUCT_NAME + ' propose only: it does not set, change or delete Anmerkungen for a person. ' +
        'Propose the mark instead, or tell the person to make the change themselves.',
      { reason: AGENT_DIRECT_EDITS_OFF.reason, op }
    )
  }
}

export const AGENT_ONLY_REASON = 'agent-only-field'

export function refuseAgentFields(input: object, fields: readonly string[]): void {
  const sent = fields.filter((field) => (input as Record<string, unknown>)[field] !== undefined)
  if (sent.length === 0 || actingReaderIsAgent()) return
  throw new UnprocessableError(`Only the workspace’s own agent sends ${sent.join(', ')}.`, { reason: AGENT_ONLY_REASON, fields: sent })
}

function requireAgentActs(session: AuthorizedSession, op: ActingOp): void {
  if (!isAgentActsEnabled(session)) throw new AgentActsOffError(op)
}

async function originOf(session: AuthorizedSession, documentId: string): Promise<ChangeOrigin> {
  const doc = await getAccessibleDocument(session, documentId, 'read')
  const turn = actingTurn()
  return {
    organizationId: session.organizationId,
    documentId: doc.id,
    conversationId: turn?.conversationId ?? '',
    answerMessageId: turn?.answerMessageId ?? null,
    onBehalfOf: session.userId,
    onBehalfOfEmail: session.email || null,
    projectId: doc.projectId ?? null,
  }
}

async function tellAttention(
  origin: ChangeOrigin,
  mark: Pick<AnnotationView, 'id' | 'number' | 'assigneeUserId'>,
  what: 'mark' | 'question' | 'reply',
  replyId: string | null
): Promise<void> {
  await onAgentWrote({
    organizationId: origin.organizationId,
    documentId: origin.documentId,
    annotationId: mark.id,
    annotationNumber: mark.number,
    projectId: origin.projectId ?? null,
    onBehalfOf: origin.onBehalfOf,
    assigneeUserId: mark.assigneeUserId,
    what,
    replyId,
  }).catch((error: unknown) => console.warn('[annotations] attention for a write of ' + PRODUCT_NAME + ' failed', mark.id, error))
}

const markChange = (mark: AnnotationView, change: Pick<AppliedChange, 'op' | 'before' | 'after'>): AppliedChange => ({
  objectKind: 'annotation',
  objectId: mark.id,
  annotationId: mark.id,
  annotationNumber: mark.number,
  ...change,
})

async function afterSet(origin: ChangeOrigin, marks: readonly AnnotationView[]): Promise<void> {
  await recordAgentChanges(
    origin,
    marks.map((mark) => markChange(mark, { op: 'create', before: null, after: markState(mark) }))
  )
  for (const mark of marks) await tellAttention(origin, mark, mark.kind === 'question' ? 'question' : 'mark', null)
}

function acceptance(session: AuthorizedSession, proposed: boolean | undefined): string | null {
  if (proposed !== false) return null
  requireAgentActs(session, 'create')
  return session.userId
}

const groupOf = (session: AuthorizedSession, link: string | undefined) =>
  link ? { findingGroupId: findingLinkGroupId(session.organizationId, actingTurn()?.conversationId ?? '', link) } : {}

export async function createAsAgent(session: AuthorizedSession, documentId: string, input: CreateAnnotationRequest) {
  const { proposed, link, ...mark } = input
  const acceptedBy = acceptance(session, proposed)
  const result = await createAgentAnnotation(session, documentId, { ...mark, ...groupOf(session, link) }, acceptedBy)
  await afterSet(await originOf(session, documentId), [result.annotation])
  return result
}

export async function createManyAsAgent(session: AuthorizedSession, documentId: string, input: CreateAnnotationBatchRequest) {
  const { proposed, link, ...marks } = input
  const acceptedBy = acceptance(session, proposed)
  const result = await createAgentAnnotationBatch(session, documentId, { ...marks, ...groupOf(session, link) }, acceptedBy)
  await afterSet(await originOf(session, documentId), result.annotations)
  return result
}

export async function updateAsAgent(
  session: AuthorizedSession,
  documentId: string,
  annotationId: string,
  input: UpdateAnnotationRequest
) {
  requireAgentActs(session, 'update')
  const { before, after, changed } = await updateAnnotationForAsker(session, documentId, annotationId, input)
  if (changed.length > 0) {
    await recordAgentChanges(await originOf(session, documentId), [
      markChange(after, { op: 'update', before: fieldsOf(before, changed), after: fieldsOf(after, changed) }),
    ])
  }
  return { annotation: after, noted: changed.length > 0 }
}

export async function deleteAsAgent(session: AuthorizedSession, documentId: string, annotationId: string): Promise<null> {
  requireAgentActs(session, 'delete')
  const mark = await readAnnotation(session, documentId, annotationId)
  await deleteAnnotation(session, documentId, annotationId, AGENT)
  await recordAgentChanges(await originOf(session, documentId), [markChange(mark, { op: 'delete', before: markState(mark), after: null })])
  return null
}

export async function replyAsAgent(session: AuthorizedSession, documentId: string, annotationId: string, input: CreateReplyRequest) {
  const result = await replyToAnnotation(session, documentId, annotationId, input, AGENT)
  const { annotation, replyId } = result
  const stored = annotation.replies.find((entry) => entry.id === replyId)
  const origin = await originOf(session, documentId)
  await recordAgentChanges(origin, [
    {
      objectKind: 'annotation_reply',
      objectId: replyId,
      annotationId: annotation.id,
      annotationNumber: annotation.number,
      op: 'create',
      before: null,
      after: replyState(stored?.body ?? input.body.trim()),
    },
  ])
  await tellAttention(origin, annotation, 'reply', replyId)
  return result
}

export { AGENT_MARK_FIELDS, AGENT_UPDATE_FIELDS }
