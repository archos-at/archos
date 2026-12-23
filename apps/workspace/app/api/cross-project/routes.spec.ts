/**
 * @vitest-environment node
 */

import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { LEGACY_AGENT_KIND } from '@/lib/legacy-agent-kind'
vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({ userId: 'user_requester', organizationId: 'org_1', role: 'member', permissions: [] }),
}))
vi.mock('@/lib/agent-api/acting-session', () => ({ actingTurn: vi.fn(), actingDoor: vi.fn() }))
vi.mock('@/lib/conversation-context/audience', () => ({ readConversationRow: vi.fn() }))
vi.mock('@/lib/cross-project/service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/cross-project/service')>()),
  searchAcrossProjects: vi.fn(async () => ({ hits: [] })),
  listLookupProjects: vi.fn(async () => ({ projects: [] })),
  readProjectBrief: vi.fn(async () => ({ facts: '' })),
}))

import { actingDoor, actingTurn } from '@/lib/agent-api/acting-session'
import { readConversationRow } from '@/lib/conversation-context/audience'
import { listLookupProjects, readProjectBrief, searchAcrossProjects } from '@/lib/cross-project/service'
import { POST as brief } from './brief/route'
import { POST as projects } from './projects/route'
import { POST as search } from './search/route'

const PROJECT = '33333333-3333-4333-8333-333333333333'
const ANSWER = '5a5a5a5a-0000-4000-8000-000000000001'

const post = (route: typeof search, path: string, body: unknown) =>
  route(
    new NextRequest(`https://grid.test/api/cross-project/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({}) },
  )

const callerOf = (mocked: typeof searchAcrossProjects | typeof listLookupProjects | typeof readProjectBrief) =>
  vi.mocked(mocked).mock.calls[0]?.[0]

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(actingTurn).mockReturnValue(undefined)
  vi.mocked(actingDoor).mockReturnValue(undefined)
  vi.mocked(readConversationRow).mockResolvedValue({
    exists: true,
    projectId: PROJECT,
    createdBy: 'user_requester',
    visibility: 'private',
    grantees: [],
    version: 3,
  })
})

describe('the lookups the agent asks in a conversation', () => {
  beforeEach(() => {
    vi.mocked(actingTurn).mockReturnValue({ conversationId: 's_conv_1', answerMessageId: ANSWER, focus: null, kind: 'chat' })
    vi.mocked(actingDoor).mockReturnValue({ door: LEGACY_AGENT_KIND, sessionSource: 'ui' })
  })

  it('judge the turn’s conversation, its project and the answer it writes, never a body’s word for them', async () => {
    const response = await post(search, 'search', { query: 'Dachdetail', conversationId: 's_other', answerMessageId: 'x' })

    expect(response.status).toBe(200)
    expect(callerOf(searchAcrossProjects)).toMatchObject({
      conversationId: 's_conv_1',
      currentProjectId: PROJECT,
      answerMessageId: ANSWER,
    })
    expect(vi.mocked(searchAcrossProjects).mock.calls[0]?.[1]).toMatchObject({ query: 'Dachdetail', scope: 'similar' })
    expect(vi.mocked(searchAcrossProjects).mock.calls[0]?.[1]).not.toHaveProperty('conversationId')
    expect(readConversationRow).toHaveBeenCalledWith('org_1', 's_conv_1')
  })

  it('list and read a brief the same way, a conversation outside every project included', async () => {
    vi.mocked(readConversationRow).mockResolvedValue({ exists: true, projectId: null, createdBy: null, visibility: 'private', grantees: [], version: null })

    expect((await post(projects, 'projects', {})).status).toBe(200)
    expect((await post(brief, 'brief', { projectId: PROJECT })).status).toBe(200)

    expect(callerOf(listLookupProjects)).toMatchObject({ conversationId: 's_conv_1', currentProjectId: null })
    expect(callerOf(readProjectBrief)).toMatchObject({ conversationId: 's_conv_1', currentProjectId: null })
  })

  it('refuse the in-product agent outside a conversation, rather than reach as the person', async () => {
    vi.mocked(actingTurn).mockReturnValue(undefined)

    expect((await post(search, 'search', { query: 'Dachdetail' })).status).toBe(400)
    expect(searchAcrossProjects).not.toHaveBeenCalled()
  })
})

describe('the lookups a person, or an agent acting for them outside a conversation, calls', () => {
  it('reach as the person, with no conversation to judge or record and no project to leave out', async () => {
    vi.mocked(actingDoor).mockReturnValue({ door: 'mcp', sessionSource: 'mcp' })

    await post(search, 'search', { query: 'Dachdetail' })
    await post(projects, 'projects', {})
    await post(brief, 'brief', { projectId: PROJECT })

    const person = { conversationId: null, currentProjectId: null, answerMessageId: null }
    expect(callerOf(searchAcrossProjects)).toMatchObject(person)
    expect(callerOf(listLookupProjects)).toMatchObject(person)
    expect(callerOf(readProjectBrief)).toMatchObject(person)
    expect(readConversationRow).not.toHaveBeenCalled()
  })
})

describe('what a lookup takes', () => {
  it('hands the fact filter to the service as sent, and refuses one it does not know rather than ignoring it', async () => {
    const projectFacts = { federal_state: ['tyrol'], building_class: [4] }
    await post(search, 'search', { query: 'Dachdetail', projectFacts })
    await post(projects, 'projects', { projectFacts })

    expect(vi.mocked(searchAcrossProjects).mock.calls[0]?.[1]).toMatchObject({ projectFacts })
    expect(vi.mocked(listLookupProjects).mock.calls[0]?.[1]).toMatchObject({ projectFacts })
    expect((await post(search, 'search', { query: 'Dach', projectFacts: { farbe: ['rot'] } })).status).toBe(400)
    expect((await post(projects, 'projects', { projectFacts: { federal_state: ['mars'] } })).status).toBe(400)
  })

  it('refuses a named search that names no project, and a brief of no project', async () => {
    expect((await post(search, 'search', { query: 'Dachdetail', scope: 'named' })).status).toBe(400)
    expect((await post(brief, 'brief', {})).status).toBe(400)
    expect(searchAcrossProjects).not.toHaveBeenCalled()
    expect(readProjectBrief).not.toHaveBeenCalled()
  })
})
