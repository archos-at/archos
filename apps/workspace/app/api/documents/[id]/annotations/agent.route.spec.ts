import { onAPage, writtenHere } from '@/lib/annotations/anchor-facts'
/**
 * @vitest-environment node
 */

import { LEGACY_AGENT_KIND } from '@/lib/legacy-agent-kind'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const SESSION = vi.hoisted(() => ({
  userId: 'user_1',
  organizationId: 'org_1',
  email: '',
  name: 'Martin Huber',
  role: 'member',
  permissions: [],
  featureFlags: ['agent-direct-edits'] as string[] | null,
}))

vi.mock('@/lib/bim/model-queries', () => ({ findBimModelByDocument: vi.fn().mockResolvedValue(null) }))
vi.mock('@/lib/auth/require-auth', () => ({ requireAuthorizedSession: vi.fn(async () => SESSION) }))
vi.mock('@/lib/agent-api/acting-session', () => ({ actingReaderIsAgent: vi.fn(), actingTurn: vi.fn() }))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/realtime/document-channel', () => ({ publishToDocumentRoom: vi.fn(async () => undefined) }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn() }))
vi.mock('@/lib/authz/project-membership', () => ({ PERMISSION_CHECKS_AT_ONCE: 8, userHoldsProjectPermission: vi.fn(), resolveSubjectMembership: vi.fn() }))
vi.mock('@/lib/changes/repository', () => ({ insertAgentChanges: vi.fn(async () => []) }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))
vi.mock('@/lib/annotations/attention', () => ({
  onAgentWrote: vi.fn(async () => undefined),
  onMarkSettledByPerson: vi.fn(async () => undefined),
  onAssigneeChanged: vi.fn(async () => undefined),
  onMarkReplied: vi.fn(async () => undefined),
  onMarkMoved: vi.fn(async () => undefined),
  onMarkDeleted: vi.fn(async () => undefined),
  onMarksSet: vi.fn(async () => undefined),
  onMentioned: vi.fn(async () => undefined),
  onMentionsWithdrawn: vi.fn(async () => undefined),
}))
vi.mock('@/lib/annotations/set-aside', async (original) => ({
  ...(await original<typeof import('@/lib/annotations/set-aside')>()),
  holdBackSetAside: vi.fn(async (_session: unknown, _doc: unknown, marks: readonly unknown[]) => ({ kept: [...marks], notRaised: [] })),
}))
vi.mock('@/lib/annotations/repository', () => ({
  AnnotationLimitReachedError: class AnnotationLimitReachedError extends Error {},
  ReplyLimitReachedError: class ReplyLimitReachedError extends Error {},
  findDocumentAnnotation: vi.fn(),
  listDocumentAnnotations: vi.fn(),
  insertDocumentAnnotations: vi.fn(),
  updateDocumentAnnotation: vi.fn(),
  deleteDocumentAnnotation: vi.fn(),
  insertAnnotationReply: vi.fn(),
  listFindingSiblings: vi.fn(async () => []),
}))

import { actingReaderIsAgent, actingTurn } from '@/lib/agent-api/acting-session'
import { ForbiddenError } from '@/lib/api/errors'
import { onAgentWrote, onAssigneeChanged, onMarkReplied, onMarksSet } from '@/lib/annotations/attention'
import { findingLinkGroupId } from '@/lib/annotations/mark-values'
import {
  deleteDocumentAnnotation,
  findDocumentAnnotation,
  insertAnnotationReply,
  insertDocumentAnnotations,
  listDocumentAnnotations,
  updateDocumentAnnotation,
  type AnnotationChanges,
  type AnnotationRecord,
  type NewAnnotationsInput,
} from '@/lib/annotations/repository'
import { noRoundFacts } from '@/lib/annotations/round-facts'
import { recordAuditEvent } from '@/lib/audit/service'
import { userHoldsProjectPermission } from '@/lib/authz/project-membership'
import { insertAgentChanges } from '@/lib/changes/repository'
import type { DocumentAnnotationReplyRow } from '@/lib/db/schema/document-annotations'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import { AGENT_KIND, isAgentKind } from '@/lib/agent-kind'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { expectRegistered } from '@/test-utils/audit'
import { POST as createOne } from './route'
import { POST as createMany } from './batch/route'
import { DELETE as remove, PATCH as patch } from './[annotationId]/route'
import { POST as replyTo } from './[annotationId]/replies/route'

const DOC_ID = '11111111-1111-4111-8111-111111111111'
const MARK_ID = '44444444-4444-4444-8444-444444444444'
const ANSWER = '66666666-6666-4666-8666-666666666666'
const NOW = new Date('2026-10-13T08:00:00.000Z')
const DOC_ROW = { id: DOC_ID, filename: 'Plan.pdf', scope: 'project', projectId: 'proj_1', publishedVersionId: null } as Partial<Document> as Document
const NOTE = 'Erledigt: Die lichte Breite ist im Schnitt B-B mit 1,25 m kotiert.'
const MARK = { page: 1, shape: 'region', x: 0.1, y: 0.2, w: 0.3, h: 0.1, kind: 'defect', body: 'Tür ohne Feuerwiderstandsklasse', basis: 'OIB-RL 2, Pkt. 3.4' }

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})
const at = (path: string) => new Request(`https://example.test/api/documents/${DOC_ID}/annotations${path}`)
const params = (annotationId?: string) => ({ params: Promise.resolve({ id: DOC_ID, ...(annotationId ? { annotationId } : {}) }) })

const mark = (body: unknown) => createOne(new Request(at(''), json('POST', body)), params())
const marks = (body: unknown) => createMany(new Request(at('/batch'), json('POST', body)), params())
const change = (body: unknown, id = MARK_ID) => patch(new Request(at(`/${id}`), json('PATCH', body)), params(id))
const drop = (id = MARK_ID) => remove(new Request(at(`/${id}`), { method: 'DELETE' }), params(id))
const reply = (body: unknown, id = MARK_ID) => replyTo(new Request(at(`/${id}/replies`), json('POST', body)), params(id))

let rows: Map<string, AnnotationRecord>

const record = (patch: Partial<AnnotationRecord> = {}): AnnotationRecord => ({
  ...noRoundFacts(),
  ...onAPage(),
  id: MARK_ID,
  organizationId: 'org_1',
  documentId: DOC_ID,
  versionId: null,
  number: 4,
  page: 1,
  shape: 'point',
  x: 0.4,
  y: 0.5,
  w: null,
  h: null,
  points: null,
  reading: null,
  kind: 'defect',
  body: 'Laufbreite im Treppenhaus unter 1,20 m.',
  basis: null,
  finding: null,
  findingGroupId: null,
  findingSubject: null,
  setAsideReason: null,
  setAsideNote: null,
  authorKind: 'person',
  status: 'open',
  assigneeUserId: null,
  dueOn: null,
  createdBy: 'user_2',
  createdAt: NOW,
  updatedAt: NOW,
  acceptedBy: null,
  acceptedAt: null,
  closedBy: null,
  closedAt: null,
  delegatedBy: null,
  delegatedAt: null,
  carriedFromId: null,
  mentions: [],
  revisionNumber: null,
  replies: [],
  ...patch,
})

function fakeRepository() {
  vi.mocked(findDocumentAnnotation).mockImplementation(async (_org, _doc, id) => rows.get(id) ?? null)
  vi.mocked(listDocumentAnnotations).mockImplementation(async () => [...rows.values()])
  vi.mocked(insertDocumentAnnotations).mockImplementation(async (input: NewAnnotationsInput) =>
    input.marks.map((values, index) => {
      const acceptedBy = isAgentKind(input.authorKind) ? (input.acceptedBy ?? null) : null
      const row = record({
        ...values,
        id: `55555555-5555-4555-8555-55555555555${index}`,
        number: 10 + index,
        authorKind: input.authorKind,
        createdBy: input.createdBy,
        status: isAgentKind(input.authorKind) && !acceptedBy ? 'proposed' : 'open',
        acceptedBy,
        acceptedAt: acceptedBy ? NOW : null,
      })
      rows.set(row.id, row)
      return row
    })
  )
  vi.mocked(updateDocumentAnnotation).mockImplementation(async (_org, _doc, id, expected, changes: AnnotationChanges) => {
    const current = rows.get(id)
    if (!current || current.status !== expected) return null
    const { transition, delegation, ...fields } = changes
    const next = { ...current, ...fields, ...(transition ?? {}), ...(delegation ?? {}), updatedAt: NOW }
    rows.set(id, next)
    return next
  })
  vi.mocked(insertAnnotationReply).mockImplementation(async (input) => {
    const current = rows.get(input.annotationId)
    const stored: DocumentAnnotationReplyRow = {
      ...writtenHere(),
      id: `77777777-7777-4777-8777-77777777777${current?.replies.length ?? 0}`,
      createdAt: NOW,
      ...input,
      addressesAgent: input.addressesAgent ?? false,
      mentions: input.mentions ?? [],
      editedAt: null,
    }
    if (current) rows.set(input.annotationId, { ...current, replies: [...current.replies, stored] })
    return stored
  })
  vi.mocked(deleteDocumentAnnotation).mockImplementation(async (_org, _doc, id) => rows.delete(id))
}

const stored = () => rows.get(MARK_ID) ?? record({ body: 'gone' })
const recorded = () => vi.mocked(insertAgentChanges).mock.calls.flatMap(([, changes]) => changes)
const TURN = { organizationId: 'org_1', documentId: DOC_ID, originConversationId: 'conv_1', originMessageId: ANSWER, onBehalfOf: 'user_1' }

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('REQUIRE_AUTH', 'true')
  SESSION.featureFlags = ['agent-direct-edits']
  rows = new Map([[MARK_ID, record()]])
  fakeRepository()
  vi.mocked(actingReaderIsAgent).mockReturnValue(true)
  vi.mocked(actingTurn).mockReturnValue({ conversationId: 'conv_1', answerMessageId: ANSWER, focus: null, kind: 'chat' })
  vi.mocked(getAccessibleDocument).mockResolvedValue(DOC_ROW)
  vi.mocked(userHoldsProjectPermission).mockResolvedValue(true)
  vi.mocked(loadOrganizationDirectory).mockResolvedValue(
    new Map([
      ['user_1', { userId: 'user_1', email: 'martin@buero.at', name: 'Martin Huber', profilePictureUrl: null }],
      ['user_anna', { userId: 'user_anna', email: 'anna@buero.at', name: 'Anna Berger', profilePictureUrl: null }],
      ['user_ann', { userId: 'user_ann', email: 'ann@buero.at', name: 'Anna Kurz', profilePictureUrl: null }],
    ])
  )
})

afterEach(() => {
  vi.unstubAllEnvs()
  for (const [input] of vi.mocked(recordAuditEvent).mock.calls) expectRegistered(input)
})

describe('a mark the agent sets through the document’s own operation', () => {
  it('is born a proposal by default, by the agent, with nobody behind it yet, and tells nobody', async () => {
    const response = await mark(MARK)

    expect(response.status).toBe(201)
    const { annotation } = await response.json()
    expect(rows.get(annotation.id)).toMatchObject({ status: 'proposed', authorKind: AGENT_KIND, acceptedBy: null, createdBy: 'user_1' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(onMarksSet).not.toHaveBeenCalled()
  })

  it('is set open in the asker’s name when the asker asked for exactly that mark', async () => {
    const { annotation } = await (await mark({ ...MARK, proposed: false })).json()

    expect(rows.get(annotation.id)).toMatchObject({ status: 'open', acceptedBy: 'user_1' })
    await vi.waitFor(() =>
      expect(onMarksSet).toHaveBeenCalledWith(expect.objectContaining({ by: `created_${LEGACY_AGENT_KIND}`, actorUserId: 'user_1' }))
    )
  })

  it('joins findings it links with one label into one group of this conversation', async () => {
    await mark({ ...MARK, finding: 'deviation', link: 'balcony-east' })

    expect(vi.mocked(insertDocumentAnnotations).mock.calls[0][0].marks[0]).toMatchObject({
      finding: 'deviation',
      findingGroupId: findingLinkGroupId('org_1', 'conv_1', 'balcony-east'),
    })
  })

  it('sets several at once, one finding under one label', async () => {
    const response = await marks({
      annotations: [{ ...MARK, finding: 'deviation' }, { ...MARK, x: 0.5, finding: 'deviation' }],
      link: 'balcony-east',
    })

    expect(response.status).toBe(201)
    const input = vi.mocked(insertDocumentAnnotations).mock.calls[0][0]
    expect(input).toMatchObject({ authorKind: AGENT_KIND, acceptedBy: null })
    expect(new Set(input.marks.map((values) => values.findingGroupId))).toEqual(new Set([findingLinkGroupId('org_1', 'conv_1', 'balcony-east')]))
  })

  it('runs the person’s guards: it cannot assign someone who may not answer here', async () => {
    vi.mocked(userHoldsProjectPermission).mockImplementation(async (_tenant, _project, _userId, permission) => permission === 'project:view')

    const response = await mark({ ...MARK, assigneeUserId: 'user_anna' })

    expect(response.status).toBe(422)
    expect(insertDocumentAnnotations).not.toHaveBeenCalled()
  })

  it('records each mark with the turn as a create, and tells attention of a question', async () => {
    const { annotation } = await (await mark({ ...MARK, kind: 'question', proposed: false })).json()

    expect(recorded()).toEqual([
      expect.objectContaining({ ...TURN, annotationId: annotation.id, op: 'create', before: null, after: expect.objectContaining({ status: 'open', kind: 'question' }) }),
    ])
    expect(onAgentWrote).toHaveBeenCalledWith(expect.objectContaining({ annotationId: annotation.id, what: 'question', projectId: 'proj_1' }))
  })

  it('cannot be set where the asker may only read', async () => {
    vi.mocked(getAccessibleDocument).mockImplementation(async (_session, _id, mode) => {
      if (mode === 'write') throw new ForbiddenError('read only')
      return DOC_ROW
    })

    expect((await mark(MARK)).status).toBe(403)
    expect(insertDocumentAnnotations).not.toHaveBeenCalled()
    expect(insertAgentChanges).not.toHaveBeenCalled()
  })
})

describe('what only the agent sends', () => {
  it('is refused from a person, and writes nothing', async () => {
    vi.mocked(actingReaderIsAgent).mockReturnValue(false)

    for (const response of [
      await mark({ ...MARK, proposed: true }),
      await marks({ annotations: [MARK], proposed: false }),
      await change({ status: 'resolved', note: NOTE }),
      await change({ assignee: 'Anna Berger' }),
    ]) {
      expect(response.status).toBe(422)
      await expect(response.json()).resolves.toMatchObject({ details: { reason: 'agent-only-field' } })
    }
    expect(insertDocumentAnnotations).not.toHaveBeenCalled()
    expect(updateDocumentAnnotation).not.toHaveBeenCalled()
  })
})

describe('a change the agent makes for the asker', () => {
  it('resolves in their name and says so in the thread as the agent', async () => {
    const response = await change({ status: 'resolved', note: NOTE })

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({ annotation: { status: 'resolved' }, noted: true })
    expect(stored()).toMatchObject({ status: 'resolved', closedBy: 'user_1' })
    expect(insertAnnotationReply).toHaveBeenCalledWith(
      expect.objectContaining({ authorKind: AGENT_KIND, body: NOTE, createdBy: 'user_1', addressesAgent: false, mentions: [] }),
      undefined
    )
  })

  it('takes a proposal over: the asker is the one who accepted it', async () => {
    rows.set(MARK_ID, record({ authorKind: AGENT_KIND, status: 'proposed', createdBy: 'user_1' }))

    expect((await change({ status: 'open', note: 'Übernommen.' })).status).toBe(200)
    expect(stored()).toMatchObject({ status: 'open', acceptedBy: 'user_1' })
  })

  it('assigns by the name the asker used, tells the new Zuständige once, and the note tells nobody twice', async () => {
    const response = await change({ assignee: 'Anna Berger', dueOn: '2026-10-20', note: 'Anna übernimmt.' })

    await expect(response.json()).resolves.toMatchObject({ annotation: { assigneeUserId: 'user_anna', dueOn: '2026-10-20' }, noted: true })
    await vi.waitFor(() => expect(onAssigneeChanged).toHaveBeenCalledTimes(1))
    expect(onAssigneeChanged).toHaveBeenCalledWith(expect.objectContaining({ byAgent: true, assigneeUserId: 'user_anna' }))
    expect(onMarkReplied).not.toHaveBeenCalled()
  })

  it.each([
    ['Anna', 'assignee-ambiguous'],
    ['Niemand', 'assignee-unknown'],
  ])('asks back when „%s“ names nobody clearly, and changes nothing', async (name, reason) => {
    const response = await change({ assignee: name, note: 'Übernimmt.' })

    expect(response.status).toBe(422)
    await expect(response.json()).resolves.toMatchObject({ details: { reason } })
    expect(updateDocumentAnnotation).not.toHaveBeenCalled()
    expect(insertAnnotationReply).not.toHaveBeenCalled()
  })

  it('needs its note, and keeps to what an asked change moves', async () => {
    expect((await change({ status: 'resolved' })).status).toBe(422)
    expect((await change({ finding: 'met', note: NOTE })).status).toBe(422)
    expect((await change({ note: NOTE })).status).toBe(400)
    expect(updateDocumentAnnotation).not.toHaveBeenCalled()
  })

  it('refuses a stale expectedStatus with a 409, posts no note and records nothing', async () => {
    rows.set(MARK_ID, record({ status: 'resolved', closedBy: 'user_2', closedAt: NOW }))

    const response = await change({ status: 'open', expectedStatus: 'open', note: NOTE })

    expect(response.status).toBe(409)
    expect(insertAnnotationReply).not.toHaveBeenCalled()
    expect(insertAgentChanges).not.toHaveBeenCalled()
  })

  it('records only the fields that moved, as they were and as the agent left them', async () => {
    await change({ status: 'resolved', assignee: 'Anna Berger', note: NOTE })

    expect(recorded()).toEqual([
      {
        ...TURN,
        annotationId: MARK_ID,
        objectKind: 'annotation',
        objectId: MARK_ID,
        op: 'update',
        before: { status: 'open', assigneeUserId: null },
        after: { status: 'resolved', assigneeUserId: 'user_anna' },
      },
    ])
    expect(onAgentWrote).not.toHaveBeenCalled()
  })

  it('posts no note and records nothing for a change that moved nothing', async () => {
    const response = await change({ kind: 'defect', note: NOTE })

    await expect(response.json()).resolves.toMatchObject({ noted: false })
    expect(insertAnnotationReply).not.toHaveBeenCalled()
    expect(insertAgentChanges).not.toHaveBeenCalled()
  })
})

describe('a mark the agent deletes for the asker', () => {
  it('refuses one somebody else set, or a proposal nobody took over, as it would refuse the asker', async () => {
    expect((await drop()).status).toBe(403)
    rows.set(MARK_ID, record({ authorKind: AGENT_KIND, status: 'proposed', createdBy: 'user_1' }))
    expect((await drop()).status).toBe(403)
    expect(deleteDocumentAnnotation).not.toHaveBeenCalled()
  })

  it('deletes one the asker set, recording everything setting it again takes', async () => {
    rows.set(MARK_ID, record({ createdBy: 'user_1', dueOn: '2026-10-20' }))

    expect((await drop()).status).toBe(204)
    expect(rows.has(MARK_ID)).toBe(false)
    expect(recorded()).toEqual([
      expect.objectContaining({
        ...TURN,
        op: 'delete',
        before: expect.objectContaining({ body: 'Laufbreite im Treppenhaus unter 1,20 m.', dueOn: '2026-10-20' }),
        after: null,
      }),
    ])
  })
})

describe('a reply the agent writes in a thread', () => {
  it('is the agent’s, recorded by its id, and tells attention', async () => {
    rows.set(MARK_ID, record({ assigneeUserId: 'user_anna' }))

    const response = await reply({ body: 'Die Breite ist im Schnitt B-B kotiert.' })

    expect(response.status).toBe(201)
    const { replyId } = await response.json()
    expect(stored().replies[0]).toMatchObject({ authorKind: AGENT_KIND, body: 'Die Breite ist im Schnitt B-B kotiert.' })
    expect(recorded()).toEqual([
      { ...TURN, annotationId: MARK_ID, objectKind: 'annotation_reply', objectId: replyId, op: 'create', before: null, after: { body: 'Die Breite ist im Schnitt B-B kotiert.' } },
    ])
    expect(onAgentWrote).toHaveBeenCalledWith(expect.objectContaining({ annotationId: MARK_ID, assigneeUserId: 'user_anna', what: 'reply', replyId }))
  })
})

describe('an office that has the agent propose only', () => {
  const refusal = (op: string) => ({ code: 'AGENT_DIRECT_EDITS_OFF', details: { reason: 'agent-direct-edits-off', op } })

  beforeEach(() => {
    SESSION.featureFlags = []
    rows = new Map([[MARK_ID, record({ createdBy: 'user_1' })]])
  })

  it('refuses to set a mark open, change or delete one, before reading anything', async () => {
    const set = await mark({ ...MARK, proposed: false })
    const moved = await change({ status: 'resolved', note: NOTE })
    const gone = await drop()

    for (const [response, op] of [[set, 'create'], [moved, 'update'], [gone, 'delete']] as const) {
      expect(response.status).toBe(403)
      await expect(response.json()).resolves.toMatchObject(refusal(op))
    }
    expect(findDocumentAnnotation).not.toHaveBeenCalled()
    expect(insertDocumentAnnotations).not.toHaveBeenCalled()
    expect(insertAgentChanges).not.toHaveBeenCalled()
  })

  it('still proposes, and still answers in a thread', async () => {
    expect((await mark(MARK)).status).toBe(201)
    expect((await reply({ body: 'Steht im Schnitt B-B.' })).status).toBe(201)
  })

  it('fails closed on a session without the flags claim', async () => {
    SESSION.featureFlags = null

    expect((await mark({ ...MARK, proposed: false })).status).toBe(403)
    expect(insertDocumentAnnotations).not.toHaveBeenCalled()
  })
})
