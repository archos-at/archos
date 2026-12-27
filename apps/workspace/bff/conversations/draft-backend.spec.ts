// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from 'vitest'

const agentHostFetch = vi.hoisted(() => vi.fn())
vi.mock('@/lib/agent-host-fetch', () => ({ agentHostFetch }))
vi.mock('@/lib/internal-auth', async (importActual) => ({
  ...(await importActual<typeof import('@/lib/internal-auth')>()),
  internalServiceHeaders: () => ({}),
}))

import { BadRequestError, UpstreamError } from '@/lib/api/errors'
import { encodedDraftPath, listDraftPathsInBackend } from './draft-backend'

describe('the drafts of a chat', () => {
  beforeEach(() => void agentHostFetch.mockReset())

  test('are none when the agent host knows none', async () => {
    agentHostFetch.mockResolvedValue(Response.json({ detail: 'No drafts for this conversation' }, { status: 404 }))
    expect(await listDraftPathsInBackend('s_run')).toEqual([])
  })

  test('are unknown, not none, when it cannot say', async () => {
    agentHostFetch.mockResolvedValue(Response.json({}, { status: 500 }))
    await expect(listDraftPathsInBackend('s_run')).rejects.toBeInstanceOf(UpstreamError)
  })
})

describe('a draft path sent to the agent host', () => {
  test('stays inside the conversation it names', () => {
    for (const path of ['../s_other', '/drafts/../../s_other', 'drafts/./x.md', 'drafts//x.md', '..']) {
      expect(() => encodedDraftPath(path), path).toThrow(BadRequestError)
    }
  })

  test('encodes each segment of an ordinary path', () => {
    expect(encodedDraftPath('/drafts/Flächen EG.xlsx')).toBe('drafts/Fl%C3%A4chen%20EG.xlsx')
    expect(encodedDraftPath('drafts/%2e%2e')).toBe('drafts/%252e%252e')
  })
})
