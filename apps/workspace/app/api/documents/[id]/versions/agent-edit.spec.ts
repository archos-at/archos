/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({ userId: 'user_1', organizationId: 'org_1', permissions: [] }),
}))
vi.mock('@/lib/agent-api/acting-session', () => ({ actingReaderIsAgent: vi.fn(), actingTurn: vi.fn(), actingDoor: vi.fn() }))
vi.mock('@/i18n/server', () => ({ getLocale: vi.fn().mockResolvedValue('en') }))
vi.mock('@/lib/documents/lifecycle', () => ({
  listDocumentVersionViews: vi.fn(),
  forkDraftVersion: vi.fn(),
  replaceVersionContent: vi.fn(),
  toDocumentVersionView: async (_organizationId: string, value: unknown) => value,
}))
vi.mock('@/lib/documents/version-content', () => ({ readVersionContent: vi.fn() }))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn().mockResolvedValue({ filename: 'notiz.txt', contentType: 'text/plain' }) }))
vi.mock('@/lib/base-knowledge/door-guard', () => ({ refuseLicensedFileForAgent: vi.fn() }))

import { actingDoor, actingReaderIsAgent, actingTurn } from '@/lib/agent-api/acting-session'
import { forkDraftVersion, replaceVersionContent } from '@/lib/documents/lifecycle'
import { POST as fork } from './route'
import { PUT as putContent } from './[versionId]/content/route'

const TURN = { conversationId: 'conv_1', answerMessageId: null, focus: null, kind: 'chat' } as const

const call = (handler: typeof fork, url: string, method: string, params: Record<string, string>, body: unknown) =>
  handler(
    new Request(`https://grid.test${url}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    { params: Promise.resolve(params) },
  )

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(forkDraftVersion).mockResolvedValue({ id: 'ver_2' } as never)
  vi.mocked(replaceVersionContent).mockResolvedValue({ id: 'ver_2' } as never)
  vi.mocked(actingDoor).mockReturnValue(undefined)
})

const putText = () =>
  call(putContent, '/api/documents/doc_1/versions/ver_2/content', 'PUT', { id: 'doc_1', versionId: 'ver_2' }, {
    content: '# Notiz',
    ifMatch: 'sha256:abc',
  })

describe('the agent edits a filed text document in one turn: fork, then replace the draft’s text', () => {
  it('stamps the agent’s fork as made by it in the conversation of its turn, and holds it to that chat’s confinement', async () => {
    vi.mocked(actingReaderIsAgent).mockReturnValue(true)
    vi.mocked(actingTurn).mockReturnValue(TURN)

    const response = await call(fork, '/api/documents/doc_1/versions', 'POST', { id: 'doc_1' }, {})

    expect(response.status).toBe(201)
    expect(forkDraftVersion).toHaveBeenCalledWith(expect.anything(), 'doc_1', expect.any(Request), {
      actingHuman: false,
      conversationId: 'conv_1',
      origin: { conversationId: 'conv_1', locale: 'en' },
    })
  })

  it('holds the agent’s text write to its own draft of this conversation, under the conversation’s confinement', async () => {
    vi.mocked(actingReaderIsAgent).mockReturnValue(true)
    vi.mocked(actingTurn).mockReturnValue(TURN)

    await call(putContent, '/api/documents/doc_1/versions/ver_2/content', 'PUT', { id: 'doc_1', versionId: 'ver_2' }, {
      content: '# Notiz\n\nNeue Zeile',
      ifMatch: 'sha256:abc',
    })

    expect(replaceVersionContent).toHaveBeenCalledWith(
      expect.anything(),
      'doc_1',
      'ver_2',
      '# Notiz\n\nNeue Zeile',
      'sha256:abc',
      expect.objectContaining({
        actingHuman: false,
        agentOwnOnly: true,
        origin: { conversationId: 'conv_1', locale: 'en' },
      }),
    )
  })

  it('leaves a person’s fork and edit, and a proposal the person accepted, a person’s', async () => {
    vi.mocked(actingReaderIsAgent).mockReturnValue(false)

    await call(fork, '/api/documents/doc_1/versions', 'POST', { id: 'doc_1' }, {})
    await call(putContent, '/api/documents/doc_1/versions/ver_2/content', 'PUT', { id: 'doc_1', versionId: 'ver_2' }, {
      content: 'x',
      ifMatch: 'sha256:abc',
    })

    expect(forkDraftVersion).toHaveBeenCalledWith(expect.anything(), 'doc_1', expect.any(Request), {})
    const options = vi.mocked(replaceVersionContent).mock.calls[0][5]
    expect(options).not.toHaveProperty('agentOwnOnly')
    expect(options).not.toHaveProperty('actingHuman')
  })

  describe('fails closed: an in-product agent call without a chat writes no one’s draft', () => {
    beforeEach(() => {
      vi.mocked(actingReaderIsAgent).mockReturnValue(true)
      vi.mocked(actingTurn).mockReturnValue(undefined)
    })

    it('holds the text write to the agent’s own draft with no chat to own one in, so the lifecycle refuses it', async () => {
      await putText()

      const options = vi.mocked(replaceVersionContent).mock.calls[0][5]
      expect(options).toMatchObject({ actingHuman: false, agentOwnOnly: true })
      expect(options).not.toHaveProperty('origin')
    })

    it('refuses the fork as not the agent’s own (403 not-agent-own), which the door turns into a proposal', async () => {
      const response = await call(fork, '/api/documents/doc_1/versions', 'POST', { id: 'doc_1' }, {})

      expect(response.status).toBe(403)
      expect(await response.json()).toMatchObject({ details: { reason: 'not-agent-own' } })
      expect(forkDraftVersion).not.toHaveBeenCalled()
    })
  })

  it('knows an outside client by its door, not by a missing chat: its fork is marked agent with no chat and its write is not held to agent_own', async () => {
    vi.mocked(actingReaderIsAgent).mockReturnValue(true)
    vi.mocked(actingDoor).mockReturnValue({ door: 'mcp', sessionSource: 'mcp' })
    vi.mocked(actingTurn).mockReturnValue(undefined)

    await call(fork, '/api/documents/doc_1/versions', 'POST', { id: 'doc_1' }, {})
    await putText()

    expect(forkDraftVersion).toHaveBeenCalledWith(expect.anything(), 'doc_1', expect.any(Request), { actingHuman: false, conversationId: null })
    const options = vi.mocked(replaceVersionContent).mock.calls[0][5]
    expect(options).toMatchObject({ actingHuman: false })
    expect(options).not.toHaveProperty('agentOwnOnly')
  })
})
