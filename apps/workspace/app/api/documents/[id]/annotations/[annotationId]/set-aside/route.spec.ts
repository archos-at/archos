/**
 * @vitest-environment node
 *
 * `annotation-set-aside` and `annotation-set-aside-undo`: a person, the agent
 * and an outside agent set a finding aside with its reason, and undo it,
 * through the same two operations, with the same refusals and the same results.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/realtime/document-channel', () => ({ publishToDocumentRoom: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))
vi.mock('@/lib/annotations/repository', () => ({ findDocumentAnnotation: vi.fn() }))
vi.mock('@/lib/annotations/set-aside-repository', () => ({ markSetAside: vi.fn(), unmarkSetAside: vi.fn() }))
vi.mock('@/lib/annotations/attention', async (original) => ({
  ...(await original<typeof import('@/lib/annotations/attention')>()),
  onMarkSettledByPerson: vi.fn(async () => undefined),
  onMarkReopened: vi.fn(async () => undefined),
}))
vi.mock('@/lib/annotations/annotation-views', () => ({ viewOf: vi.fn(), directoryNames: vi.fn(async () => new Map()) }))

import { findOperation } from '@/lib/agent-api/catalog'
import { callOperation } from '@/lib/agent-api/dispatch'
import { isRouteOfferedTo } from '@/lib/agent-api/exposure'
import { callDecision } from '@/lib/agent-api/policy'
import type { AgentPrincipal } from '@/lib/agent-api/principal'
import { AGENT_KIND } from '@/lib/agent-kind'
import { viewOf } from '@/lib/annotations/annotation-views'
import { onMarkReopened, onMarkSettledByPerson } from '@/lib/annotations/attention'
import { findDocumentAnnotation, type AnnotationRecord } from '@/lib/annotations/repository'
import { markSetAside, unmarkSetAside } from '@/lib/annotations/set-aside-repository'
import type { AnnotationView } from '@/lib/annotations/types'
import { ForbiddenError } from '@/lib/api/errors'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'

const session = {
  userId: 'user_1',
  email: 'a@example.test',
  name: 'Anna Berger',
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'member' as const,
  permissions: [],
  featureFlags: null,
}
const DOC = { id: 'doc_1', scope: 'project', projectId: 'proj_1', publishedVersionId: 'ver_1' } as Partial<Document> as Document
const params = { id: 'doc_1', annotationId: 'ann_1' }

const mark = (values: Partial<AnnotationRecord>): AnnotationRecord =>
  ({
    id: 'ann_1',
    documentId: 'doc_1',
    status: 'proposed',
    authorKind: AGENT_KIND,
    acceptedBy: null,
    finding: 'deviation',
    setAsideReason: null,
    setAsideNote: null,
    delegatedBy: null,
    ...values,
  }) as AnnotationRecord

const op = (name: string) => {
  const found = findOperation(name)
  if (!found) throw new Error(`${name} is not in the catalog`)
  return found
}

/** What a caller reads: the status and the body, without the id each request is logged under. */
const said = ({ status, ok, body }: { status: number; ok: boolean; body: unknown }) => {
  const { requestId: _, ...rest } = (body ?? {}) as Record<string, unknown>
  return { status, ok, body: rest }
}

const asEach = async (name: string, input: Record<string, unknown>) => {
  const byPerson = said(await callOperation(op(name), input, session, 'person'))
  const byAgent = said(await callOperation(op(name), input, session, 'agent'))
  return { byPerson, byAgent }
}

let writable = true
beforeEach(() => {
  vi.clearAllMocks()
  writable = true
  vi.mocked(getAccessibleDocument).mockImplementation(async (_session, _id, intent) => {
    if (intent === 'write' && !writable) throw new ForbiddenError()
    return DOC
  })
  vi.mocked(viewOf).mockImplementation(async () => ({ id: 'ann_1', status: 'dismissed', setAside: { reason: 'agreed_with_client', note: null } }) as AnnotationView)
  vi.mocked(markSetAside).mockResolvedValue({ id: 'ann_1' } as never)
  vi.mocked(unmarkSetAside).mockResolvedValue({ id: 'ann_1' } as never)
})

describe('one set of operations for everyone', () => {
  it('offers setting aside and undoing to the agent and to outside agents; the agent’s call is a proposal the person accepts', () => {
    const agent: AgentPrincipal = { actor: AGENT_KIND, credential: 'turn', session, clientId: null, scopes: [] }
    const outside: AgentPrincipal = { actor: 'external_agent', credential: 'person', session, clientId: 'c', scopes: [] }
    for (const name of ['annotation-set-aside', 'annotation-set-aside-undo'] as const) {
      expect([isRouteOfferedTo('person', name), isRouteOfferedTo('turn', name)]).toEqual([true, true])
      expect(callDecision(agent, op(name))).toBe('propose')
      expect(callDecision(outside, op(name))).toBe('run')
    }
    expect(op('annotation-set-aside-undo')).toMatchObject({ method: 'DELETE', path: '/api/documents/[id]/annotations/[annotationId]/set-aside' })
  })
})

describe('setting a finding aside', () => {
  it('closes a proposed finding with its reason and note, compare-and-swap on its status', async () => {
    vi.mocked(findDocumentAnnotation).mockResolvedValue(mark({}))
    const { byPerson, byAgent } = await asEach('annotation-set-aside', {
      params,
      body: { reason: 'agreed_with_client', note: 'Agreed on site 28.11.' },
    })
    expect(byPerson.status).toBe(200)
    expect(byAgent).toEqual(byPerson)
    expect(markSetAside).toHaveBeenCalledWith(
      expect.objectContaining({ documentId: 'doc_1', annotationId: 'ann_1', from: 'proposed', reason: 'agreed_with_client', note: 'Agreed on site 28.11.', by: 'user_1' })
    )
  })

  it('sets an open finding aside too, without a note', async () => {
    vi.mocked(findDocumentAnnotation).mockResolvedValue(mark({ status: 'open', authorKind: 'person' }))
    const result = await callOperation(op('annotation-set-aside'), { params, body: { reason: 'intended' } }, session)
    expect(result.status).toBe(200)
    expect(markSetAside).toHaveBeenCalledWith(expect.objectContaining({ from: 'open', reason: 'intended', note: null }))
  })

  it('settles what the finding asked of its people, as every other closing does', async () => {
    vi.mocked(findDocumentAnnotation).mockResolvedValue(mark({ status: 'open', assigneeUserId: 'user_2' }))
    await callOperation(op('annotation-set-aside'), { params, body: { reason: 'intended' } }, session)
    await vi.waitFor(() =>
      expect(onMarkSettledByPerson).toHaveBeenCalledExactlyOnceWith({ organizationId: 'org_1', annotationId: 'ann_1', closed: true, answeredBy: null })
    )
  })

  it('refuses an ordinary annotation, the same way for the person, the agent and an outside agent', async () => {
    vi.mocked(findDocumentAnnotation).mockResolvedValue(mark({ finding: null }))
    const { byPerson, byAgent } = await asEach('annotation-set-aside', { params, body: { reason: 'intended' } })
    expect(byPerson.status).toBe(422)
    expect(byPerson.body).toMatchObject({ details: { reason: 'not-a-finding' } })
    expect(byAgent).toEqual(byPerson)
    expect(markSetAside).not.toHaveBeenCalled()
  })

  it('refuses a finding already closed, and one a colleague changed in the meantime', async () => {
    vi.mocked(findDocumentAnnotation).mockResolvedValue(mark({ status: 'resolved' }))
    const closed = await asEach('annotation-set-aside', { params, body: { reason: 'intended' } })
    expect(closed.byPerson).toMatchObject({ status: 409, body: { details: { reason: 'not-live' } } })
    expect(closed.byAgent).toEqual(closed.byPerson)

    vi.mocked(findDocumentAnnotation).mockResolvedValue(mark({}))
    vi.mocked(markSetAside).mockResolvedValue(null)
    const raced = await callOperation(op('annotation-set-aside'), { params, body: { reason: 'intended' } }, session)
    expect(raced.status).toBe(409)
  })

  it('refuses a reason it does not know, and a reader who may not write', async () => {
    vi.mocked(findDocumentAnnotation).mockResolvedValue(mark({}))
    await expect(callOperation(op('annotation-set-aside'), { params, body: { reason: 'later' } }, session)).rejects.toThrow()
    writable = false
    const refused = await asEach('annotation-set-aside', { params, body: { reason: 'intended' } })
    expect(refused.byPerson.status).toBe(403)
    expect(refused.byAgent).toEqual(refused.byPerson)
    expect(markSetAside).not.toHaveBeenCalled()
  })
})

describe('undoing it', () => {
  it('takes a proposal nobody took over back to a proposal', async () => {
    vi.mocked(findDocumentAnnotation).mockResolvedValue(mark({ status: 'dismissed', setAsideReason: 'intended', closedBy: 'user_1' }))
    const { byPerson, byAgent } = await asEach('annotation-set-aside-undo', { params })
    expect(byPerson.status).toBe(200)
    expect(byAgent).toEqual(byPerson)
    expect(unmarkSetAside).toHaveBeenCalledWith(expect.objectContaining({ annotationId: 'ann_1', to: 'proposed' }))
  })

  it('takes a finding that was open back to open', async () => {
    vi.mocked(findDocumentAnnotation).mockResolvedValue(
      mark({ status: 'dismissed', setAsideReason: 'not_relevant', authorKind: AGENT_KIND, acceptedBy: 'user_2' })
    )
    await callOperation(op('annotation-set-aside-undo'), { params }, session)
    expect(unmarkSetAside).toHaveBeenCalledWith(expect.objectContaining({ to: 'open' }))
  })

  it('asks its people again what setting it aside had settled', async () => {
    const closedAt = new Date('2026-12-01T08:00:00Z')
    vi.mocked(findDocumentAnnotation).mockResolvedValue(mark({ status: 'dismissed', setAsideReason: 'intended', acceptedBy: 'user_2', closedAt }))
    await callOperation(op('annotation-set-aside-undo'), { params }, session)
    await vi.waitFor(() => expect(onMarkReopened).toHaveBeenCalledExactlyOnceWith({ organizationId: 'org_1', annotationId: 'ann_1', closedAt }))
  })

  it('refuses a finding that is not set aside, the same way for everyone', async () => {
    vi.mocked(findDocumentAnnotation).mockResolvedValue(mark({ status: 'dismissed' }))
    const { byPerson, byAgent } = await asEach('annotation-set-aside-undo', { params })
    expect(byPerson).toMatchObject({ status: 409, body: { details: { reason: 'not-set-aside' } } })
    expect(byAgent).toEqual(byPerson)
    expect(unmarkSetAside).not.toHaveBeenCalled()
  })
})
