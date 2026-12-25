/**
 * @vitest-environment node
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/conversations/repository', () => ({
  deleteConversationInOrg: vi.fn(),
  findConversationInOrg: vi.fn(),
  findMessageInConversation: vi.fn(async () => null),
  insertConversation: vi.fn(),
  insertMessages: vi.fn(async () => []),
}))
vi.mock('@/lib/db/tenant-context', () => ({
  withPlatformAccess: vi.fn((_why: string, fn: () => unknown) => fn()),
  withTenant: vi.fn((_scope: unknown, fn: () => unknown) => fn()),
  withSystemReader: vi.fn((_organizationId: string, _reader: string, fn: () => unknown) => fn()),
}))
vi.mock('@/lib/projects/repository', () => ({ findProjectProfile: vi.fn(async () => null) }))
vi.mock('@/lib/citations/style', () => ({ citationStylesFor: vi.fn(async () => null) }))
vi.mock('./repository', () => ({
  deleteAskQuestion: vi.fn(),
  endAsk: vi.fn(),
  findAsk: vi.fn(),
  findAskById: vi.fn(),
  findAsksOpenBefore: vi.fn(async () => []),
  OPEN_ASKS_PAGE: 200,
  hasAskedInConversation: vi.fn(),
  insertAsk: vi.fn(),
  listAskDocuments: vi.fn(async () => []),
  markAskWorking: vi.fn(async () => true),
}))
vi.mock('@/lib/turns/headless-turn', () => ({
  runHeadlessTurn: vi.fn(async () => ({ kind: 'started' })),
  cancelHeadlessTurn: vi.fn(),
  chatSocketUrl: vi.fn(() => 'ws://agent.example.test:8000/websocket'),
}))
vi.mock('@/lib/turns/turn-context', async () => {
  const actual = await vi.importActual<typeof import('@/lib/turns/turn-context')>('@/lib/turns/turn-context')
  return { ...actual, resolveTurnContext: vi.fn() }
})

import { ConflictError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { findConversationInOrg, insertConversation, insertMessages } from '@/lib/conversations/repository'
import type { Conversation } from '@/lib/db/schema/conversations'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import { runHeadlessTurn, type HeadlessTurnRequest } from '@/lib/turns/headless-turn'
import { resolveTurnContext } from '@/lib/turns/turn-context'
import { findAsk, hasAskedInConversation, insertAsk } from './repository'
import { ASK_REQUIRES, askAgent } from './service'

const ORG = 'org_1'
const USER = 'user_anna'
const PROJECT = '44444444-4444-4444-8444-444444444444'
const OTHER = '55555555-5555-4555-8555-555555555555'
const THREAD = 's_11111111_1111_4111_8111_111111111111'
const DOCUMENT = '66666666-6666-4666-8666-666666666666'
const FRAME = { page: 2, points: [[0.1, 0.1], [0.3, 0.1], [0.3, 0.2], [0.1, 0.2]] as [number, number][] }

const SESSION = {
  userId: USER,
  name: 'Anna Weber',
  organizationId: ORG,
  featureFlags: ['agent-requests'],
} as unknown as AuthorizedSession

const plan = { id: DOCUMENT, filename: 'A-101_Grundriss_EG.pdf', scope: 'project', projectId: PROJECT, conversationId: null }

type AskRow = NonNullable<Awaited<ReturnType<typeof findAsk>>>

let row: AskRow
const turnRequest = (): HeadlessTurnRequest => vi.mocked(runHeadlessTurn).mock.calls[0]?.[0] as HeadlessTurnRequest

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('INTERNAL_API_TOKEN', 'internal-secret')
  vi.stubEnv('REQUIRE_AUTH', 'true')
  vi.mocked(getAccessibleDocument).mockResolvedValue(plan as Document)
  vi.mocked(insertAsk).mockImplementation(async (values) => {
    const times = { createdAt: new Date(), updatedAt: new Date(), endedAt: null }
    row = { state: 'submitted', reason: null, ...times, ...values } as AskRow
    return row
  })
  vi.mocked(findAsk).mockImplementation(async () => row)
  vi.mocked(resolveTurnContext).mockImplementation(async (_session, request) => ({
    scope: [],
    scopedCollections: [],
    header: '',
    conversationId: request.conversationId,
    organizationId: ORG,
    userId: USER,
    projectId: request.projectId,
    memoryReflectionEnabled: false,
  }))
})

afterEach(() => vi.unstubAllEnvs())

describe('an ask about a place on a document', () => {
  it('runs in the document’s project, and hands the turn the document and the outline', async () => {
    const focus = { documentId: DOCUMENT, region: FRAME }
    await askAgent(SESSION, { question: 'Was ist hier eingezeichnet?', focus }, { waitMs: 0 })
    expect(getAccessibleDocument).toHaveBeenCalledWith(SESSION, DOCUMENT, 'read')
    expect(requireProjectAccess).toHaveBeenCalledWith(SESSION, PROJECT, ['project:chat', 'project:edit'])
    expect(vi.mocked(insertConversation).mock.calls[0]?.[0]).toMatchObject({ projectId: PROJECT, startedInPersonal: false })
    expect(turnRequest().message).toMatchObject({
      text: 'Was ist hier eingezeichnet?',
      focus_file_name: 'A-101_Grundriss_EG.pdf',
      focus_document_id: DOCUMENT,
      focus_shelf: 'project',
      focus_region: { page: 2, points: FRAME.points, annotation_id: null },
      trigger: { kind: 'agent_consult' },
    })
  })

  it('needs a server that reads the outline, so the place is never dropped or refused on the way', async () => {
    await askAgent(SESSION, { question: 'Was ist hier?', focus: { documentId: DOCUMENT, region: FRAME } }, { waitMs: 0 })
    expect(turnRequest().requires).toEqual([...ASK_REQUIRES, 'user_message.focus_region.points'])
  })

  it('needs a server that reads an element when it asks about one of a model', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue({ ...plan, filename: 'Haus-A.ifc' } as Document)
    const focus = { documentId: DOCUMENT, element: { globalId: '2O2Fr$t4X7Zf8NOew3FLOH' } }
    await askAgent(SESSION, { question: 'Ist die breit genug?', focus }, { waitMs: 0 })
    expect(turnRequest().message).toMatchObject({ focus_element: { global_id: '2O2Fr$t4X7Zf8NOew3FLOH' } })
    expect(turnRequest().requires).toEqual([...ASK_REQUIRES, 'user_message.focus_element'])
  })

  it('needs a server that reads a passage when it asks about one of a text file', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue({ ...plan, filename: 'Brandschutz.md', contentType: 'text/markdown' } as Document)
    const focus = { documentId: DOCUMENT, passage: { text: '§ 3 Abs. 2' } }
    await askAgent(SESSION, { question: 'Gilt das im Keller?', focus }, { waitMs: 0 })
    expect(turnRequest().message).toMatchObject({ focus_passage: { text: '§ 3 Abs. 2' } })
    expect(turnRequest().requires).toEqual([...ASK_REQUIRES, 'user_message.focus_passage'])
  })

  it('asks about the whole document when it names no place', async () => {
    await askAgent(SESSION, { question: 'Welcher Index?', focus: { documentId: DOCUMENT } }, { waitMs: 0 })
    expect(turnRequest().message).toMatchObject({ focus_document_id: DOCUMENT })
    expect(turnRequest().message).not.toHaveProperty('focus_region')
    expect(turnRequest().requires).toEqual(ASK_REQUIRES)
  })

  it('refuses a document of another project before it writes a conversation, an ask or the question', async () => {
    const asked = askAgent(SESSION, { question: 'Was ist hier?', projectId: OTHER, focus: { documentId: DOCUMENT } })
    await expect(asked).rejects.toBeInstanceOf(ConflictError)
    expect(insertConversation).not.toHaveBeenCalled()
    expect(insertAsk).not.toHaveBeenCalled()
    expect(insertMessages).not.toHaveBeenCalled()
  })

  it('refuses a place the file cannot have before it writes a conversation', async () => {
    const focus = { documentId: DOCUMENT, element: { globalId: '2O2Fr$t4X7Zf8NOew3FLOH' } }

    await expect(askAgent(SESSION, { question: 'Ist die breit genug?', focus })).rejects.toMatchObject({ status: 422 })

    expect(insertConversation).not.toHaveBeenCalled()
    expect(insertAsk).not.toHaveBeenCalled()
  })

  it('refuses to follow up in a conversation of another project', async () => {
    const elsewhere = { id: THREAD, organizationId: ORG, createdBy: USER, projectId: OTHER, deletedAt: null, startedInPersonal: false }
    vi.mocked(findConversationInOrg).mockResolvedValue(elsewhere as Conversation)
    vi.mocked(hasAskedInConversation).mockResolvedValue(true)
    const asked = askAgent(SESSION, { question: 'Und hier?', conversationId: THREAD, focus: { documentId: DOCUMENT } })
    await expect(asked).rejects.toThrow(/another project/)
    expect(insertAsk).not.toHaveBeenCalled()
  })
})
