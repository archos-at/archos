import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ResourceSharingState } from '@/lib/sharing/types'

const hub = vi.hoisted(() => ({
  connectionListeners: new Set<(connected: boolean) => void>(),
}))
vi.mock('../lib/event-hub', () => ({
  subscribeToEvents: () => () => {},
  subscribeToConnection: (listener: (connected: boolean) => void) => {
    hub.connectionListeners.add(listener)
    listener(true)
    return () => hub.connectionListeners.delete(listener)
  },
}))

import { useAwaitingState, useMentionCandidates, useShareCandidates, useSharing } from './use-sharing'
import { PRODUCT_NAME } from '@/lib/brand'
import { useChatStore } from '@/features/chat/store'
import type { Conversation } from '@/features/chat/types'

const RESOURCE_ID = 's_conv_new'
const URL = `/api/sharing/conversation/${RESOURCE_ID}`

const LADDER_MS = 500 + 1_000 + 2_000 + 4_000
const LADDER_RUNGS = 4

const sharingState = (): ResourceSharingState => ({
  resourceType: 'conversation',
  resourceId: RESOURCE_ID,
  visibility: 'private',
  allowedVisibilities: ['private', 'project', 'organization'],
  myRole: 'owner',
  canManage: true,
  canEscalate: false,
  entries: [],
  shared: false,
})

const ok = (): Response =>
  ({ ok: true, status: 200, json: async () => sharingState() }) as unknown as Response

const notFound = (): Response =>
  ({ ok: false, status: 404, json: async () => ({ error: 'not-found' }) }) as unknown as Response

const fetchMock = vi.fn<(input: string) => Promise<Response>>()

beforeEach(() => {
  vi.useFakeTimers()
  fetchMock.mockReset()
  hub.connectionListeners.clear()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const tick = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

const runLadder = () => tick(LADDER_MS)

describe('useSharing — a resource the server does not have yet', () => {
  test('converges once the conversation lands, with nothing prompting it', async () => {
    fetchMock.mockResolvedValueOnce(notFound()).mockResolvedValue(ok())

    const { result } = renderHook(() => useSharing('conversation', RESOURCE_ID, true))

    await tick(0)
    expect(result.current.state).toBeNull()

    await runLadder()

    expect(result.current.state).not.toBeNull()
    expect(result.current.state?.resourceId).toBe(RESOURCE_ID)
    expect(result.current.loadError).toBe(false)
    expect(result.current.loading).toBe(false)
  })

  test('reports loading, not failure, while the ladder is still walking', async () => {
    fetchMock.mockResolvedValue(notFound())

    const { result } = renderHook(() => useSharing('conversation', RESOURCE_ID, true))

    await tick(600)

    expect(result.current.loadError).toBe(false)
    expect(result.current.loading).toBe(true)
  })

  test('gives up after the ladder rather than polling a resource that is gone', async () => {
    fetchMock.mockResolvedValue(notFound())

    const { result } = renderHook(() => useSharing('conversation', RESOURCE_ID, true))

    await runLadder()
    expect(result.current.loadError).toBe(true)
    expect(result.current.loading).toBe(false)

    const attempts = fetchMock.mock.calls.length
    expect(attempts).toBe(1 + LADDER_RUNGS)

    await tick(600_000)
    expect(fetchMock).toHaveBeenCalledTimes(attempts)
  })

  test('a manual refresh walks a fresh ladder after the first one is spent', async () => {
    fetchMock.mockResolvedValue(notFound())

    const { result } = renderHook(() => useSharing('conversation', RESOURCE_ID, true))
    await runLadder()
    expect(result.current.loadError).toBe(true)

    fetchMock.mockResolvedValue(ok())
    act(() => result.current.refresh())
    await tick(0)

    expect(result.current.state).not.toBeNull()
    expect(result.current.loadError).toBe(false)
  })

  test('switching resource abandons the retry in flight', async () => {
    fetchMock.mockResolvedValue(notFound())

    const { rerender } = renderHook(
      ({ id }: { id: string }) => useSharing('conversation', id, true),
      { initialProps: { id: RESOURCE_ID } },
    )
    await tick(0)

    fetchMock.mockClear()
    fetchMock.mockResolvedValue(ok())
    rerender({ id: 's_conv_other' })
    await runLadder()

    expect(fetchMock.mock.calls.length).toBeGreaterThan(0)
    for (const [input] of fetchMock.mock.calls) {
      expect(input).toBe('/api/sharing/conversation/s_conv_other')
    }
  })

  test('never shows the people of one chat on the next, and says when the next could not be loaded', async () => {
    fetchMock.mockResolvedValueOnce(ok()).mockResolvedValue(notFound())
    const { result, rerender } = renderHook(({ id }: { id: string }) => useSharing('conversation', id, true), {
      initialProps: { id: RESOURCE_ID },
    })
    await tick(0)
    expect(result.current.state?.resourceId).toBe(RESOURCE_ID)

    rerender({ id: 's_conv_other' })
    expect(result.current.state).toBeNull()
    expect(result.current.loading).toBe(true)

    await runLadder()
    expect(result.current.state).toBeNull()
    expect(result.current.loadError).toBe(true)
  })

  test('a gated org asks nothing and schedules nothing', async () => {
    const { result } = renderHook(() => useSharing('conversation', RESOURCE_ID, false))

    await runLadder()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.current.state).toBeNull()
    expect(result.current.loading).toBe(false)
  })
})

describe('useSharing — the ordinary path', () => {
  test('reads once when the resource is already there', async () => {
    fetchMock.mockResolvedValue(ok())

    const { result } = renderHook(() => useSharing('conversation', RESOURCE_ID, true))

    await tick(0)
    expect(result.current.state).not.toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(URL)

    await runLadder()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('useSharing — the chat in the rail', () => {
  const listed = (): Conversation => ({
    id: RESOURCE_ID,
    userId: 'user-1',
    title: 'Stellplätze',
    messages: [],
    createdAt: new Date('2026-12-11T08:00:00Z'),
    updatedAt: new Date('2026-12-11T08:00:00Z'),
  })
  const sharedNow = (): Response =>
    ({ ok: true, status: 200, json: async () => ({ ...sharingState(), visibility: 'project', shared: true }) }) as unknown as Response

  test('is marked shared the moment the share is saved, with no reload of the chat list', async () => {
    useChatStore.setState({ conversations: [listed()], currentConversation: listed() })
    fetchMock.mockResolvedValueOnce(ok()).mockResolvedValue(sharedNow())
    const { result } = renderHook(() => useSharing('conversation', RESOURCE_ID, true))
    await tick(0)
    expect(useChatStore.getState().conversations[0]?.shared).not.toBe(true)

    await act(async () => {
      expect(await result.current.setVisibility('project')).toBe(true)
    })

    expect(useChatStore.getState().conversations[0]?.shared).toBe(true)
    expect(useChatStore.getState().currentConversation?.shared).toBe(true)
  })

  test('is marked private again once the share is taken back', async () => {
    useChatStore.setState({ conversations: [{ ...listed(), shared: true }], currentConversation: null })
    fetchMock.mockResolvedValue(ok())
    renderHook(() => useSharing('conversation', RESOURCE_ID, true))
    await tick(0)

    expect(useChatStore.getState().conversations[0]?.shared).toBe(false)
  })
})

const CONVERSATION_ID = 's_conv_new'
const MENTION_URL = `/api/conversations/${CONVERSATION_ID}/mention-candidates`

const candidates = (): Response =>
  ({
    ok: true,
    status: 200,
    json: async () => ({ candidates: [{ kind: 'agent', id: 'agent', name: PRODUCT_NAME }] }),
  }) as unknown as Response

describe('useMentionCandidates — before the conversation exists', () => {
  test('asks nothing at all while there is no conversation id', async () => {
    const { result } = renderHook(() => useMentionCandidates(null, true))

    await runLadder()
    act(() => result.current.restart())
    await runLadder()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.current.data).toBeNull()
    expect(result.current.loading).toBe(false)
  })

  test('gives up after the ladder when the row is genuinely absent', async () => {
    fetchMock.mockResolvedValue(notFound())

    const { result } = renderHook(() => useMentionCandidates(CONVERSATION_ID, true))

    await runLadder()

    expect(fetchMock).toHaveBeenCalledTimes(LADDER_RUNGS + 1)
    expect(fetchMock).toHaveBeenCalledWith(MENTION_URL)
    expect(result.current.data).toBeNull()
    expect(result.current.loading).toBe(false)
  })

  test('a restart against a row that is STILL missing only burns the ladder again', async () => {
    fetchMock.mockResolvedValue(notFound())
    const { result } = renderHook(() => useMentionCandidates(CONVERSATION_ID, true))
    await runLadder()
    fetchMock.mockClear()

    act(() => result.current.restart())
    await runLadder()

    expect(fetchMock).toHaveBeenCalledTimes(LADDER_RUNGS + 1)
    expect(result.current.data).toBeNull()
  })

  test('converges the moment the row appears, with nothing prompting it', async () => {
    fetchMock.mockResolvedValueOnce(notFound()).mockResolvedValue(candidates())

    const { result } = renderHook(() => useMentionCandidates(CONVERSATION_ID, true))

    await runLadder()

    expect(result.current.data).not.toBeNull()
    expect(result.current.loading).toBe(false)
  })

  test('a gated org asks nothing and schedules nothing', async () => {
    const { result } = renderHook(() => useMentionCandidates(CONVERSATION_ID, false))

    await runLadder()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.current.data).toBeNull()
  })
})

describe('useSharing — a share the owner must confirm (ADR-0193)', () => {
  test('retries the refused grant with the confirmation, and only that grant', async () => {
    const refused = {
      ok: false,
      status: 409,
      json: async () => ({ error: 'CONFLICT', details: { reason: 'personal-shelf-content', confirmable: true } }),
    } as unknown as Response
    fetchMock.mockResolvedValueOnce(ok()).mockResolvedValueOnce(refused).mockResolvedValue(ok())
    const { result } = renderHook(() => useSharing('conversation', RESOURCE_ID, true))
    await tick(0)

    await act(async () => {
      expect(await result.current.grant('user_ina', 'viewer')).toBe(false)
    })
    expect(result.current.failure).toMatchObject({ reason: 'personal-shelf-content', confirmable: true })

    await act(async () => {
      expect(await result.current.confirmPersonalShelf()).toBe(true)
    })
    const [, init] = fetchMock.mock.calls.at(-1) as unknown as [string, RequestInit]
    expect(JSON.parse(String(init.body))).toEqual({ subjectUserId: 'user_ina', role: 'viewer', confirmPersonalShelf: true })
    expect(result.current.failure).toBeNull()
  })

  test('switching resource drops the refusal and never confirms the earlier grant on the new resource', async () => {
    const refused = {
      ok: false,
      status: 409,
      json: async () => ({ error: 'CONFLICT', details: { reason: 'personal-shelf-content', confirmable: true } }),
    } as unknown as Response
    fetchMock.mockResolvedValueOnce(ok()).mockResolvedValueOnce(refused).mockResolvedValue(ok())
    const { result, rerender } = renderHook(({ id }: { id: string }) => useSharing('conversation', id, true), {
      initialProps: { id: RESOURCE_ID },
    })
    await tick(0)
    await act(async () => {
      await result.current.grant('user_ina', 'viewer')
    })
    expect(result.current.failure).not.toBeNull()

    rerender({ id: 's_conv_other' })
    await tick(0)
    fetchMock.mockClear()

    expect(result.current.failure).toBeNull()
    await act(async () => {
      expect(await result.current.confirmPersonalShelf()).toBe(false)
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('useAwaitingState — after the reader went to another chat', () => {
  const awaited = (id: string): Response =>
    ({ ok: true, status: 200, json: async () => ({ pending: [{ id }], awaitingMe: false }) }) as unknown as Response
  const waitingFor = (hook: { current: ReturnType<typeof useAwaitingState> }) => hook.current.awaiting?.pending.map(({ id }) => id)

  test('a late answer for the chat that was left does not land in this one', async () => {
    let answerLeft = (_response: Response): void => {}
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => (answerLeft = resolve))).mockResolvedValue(awaited('here'))
    const { result, rerender } = renderHook(({ id, shared }) => useAwaitingState(id, shared), {
      initialProps: { id: 'left', shared: true },
    })
    rerender({ id: 'here', shared: true })
    await tick(0)
    await act(async () => answerLeft(awaited('left')))
    expect(waitingFor(result)).toEqual(['here'])
  })

  test('a private chat waits for nobody, whatever the shared one before it answers', async () => {
    let answerLeft = (_response: Response): void => {}
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => (answerLeft = resolve)))
    const { result, rerender } = renderHook(({ id, shared }: { id: string | null; shared: boolean }) => useAwaitingState(id, shared), {
      initialProps: { id: 'left' as string | null, shared: true },
    })
    rerender({ id: null, shared: false })
    await act(async () => answerLeft(awaited('left')))
    expect(result.current.awaiting).toBeNull()
  })

  test('shows nothing of the chat that was left while, or although, this one does not answer', async () => {
    fetchMock.mockResolvedValueOnce(awaited('left')).mockResolvedValue(notFound())
    const { result, rerender } = renderHook(({ id }) => useAwaitingState(id, true), { initialProps: { id: 'left' } })
    await tick(0)
    expect(waitingFor(result)).toEqual(['left'])
    rerender({ id: 'here' })
    expect(result.current.awaiting).toBeNull()
    await tick(0)
    expect(result.current.awaiting).toBeNull()
  })
})

describe('useSharing — one invite pressed right after the other', () => {
  const answered = (status: number, body: unknown): Response =>
    ({ ok: status < 400, status, json: async () => body }) as unknown as Response
  const withAccess = (...ids: string[]): Response =>
    answered(200, {
      ...sharingState(),
      entries: ids.map((userId) => ({
        person: { userId, name: userId, email: null, profilePictureUrl: null },
        role: 'collaborator',
        reason: 'grant',
        grantedBy: null,
      })),
    })
  const refusal = answered(409, { error: 'CONFLICT', details: { reason: 'personal-shelf-content', confirmable: true } })
  const invitesSent = (): string[] =>
    (fetchMock.mock.calls as unknown as [string, RequestInit?][]).flatMap(([, init]) =>
      init?.method === 'POST' ? [JSON.parse(String(init.body)).subjectUserId as string] : [],
    )

  test('waits for the first answer, so a late one never drops the second person', async () => {
    let answerFirst = (_response: Response): void => {}
    fetchMock
      .mockResolvedValueOnce(ok())
      .mockImplementationOnce(() => new Promise((resolve) => (answerFirst = resolve)))
      .mockResolvedValue(withAccess('bert', 'clara'))
    const { result } = renderHook(() => useSharing('conversation', RESOURCE_ID, true))
    await tick(0)

    let both = Promise.resolve([false, false])
    await act(async () => {
      both = Promise.all([result.current.grant('bert'), result.current.grant('clara')])
    })
    expect(invitesSent()).toEqual(['bert'])
    expect(result.current.saving).toBe(true)

    await act(async () => {
      answerFirst(withAccess('bert'))
      expect(await both).toEqual([true, true])
    })
    expect(invitesSent()).toEqual(['bert', 'clara'])
    expect(result.current.state?.entries.map((entry) => entry.person.userId)).toEqual(['bert', 'clara'])
    expect(result.current.saving).toBe(false)
  })

  test('keeps saying what was refused when the next invite works, and confirms the refused one', async () => {
    fetchMock.mockResolvedValueOnce(ok()).mockResolvedValueOnce(refusal).mockResolvedValue(withAccess('clara'))
    const { result } = renderHook(() => useSharing('conversation', RESOURCE_ID, true))
    await tick(0)

    await act(async () => {
      expect(await Promise.all([result.current.grant('bert'), result.current.grant('clara')])).toEqual([false, true])
    })
    expect(result.current.failure).toMatchObject({ reason: 'personal-shelf-content', confirmable: true })

    await act(async () => {
      await result.current.confirmPersonalShelf()
    })
    expect(invitesSent()).toEqual(['bert', 'clara', 'bert'])
  })
})

describe('useShareCandidates', () => {
  test('is loading from its first render, never an office with nobody in it', async () => {
    fetchMock.mockResolvedValue(notFound())
    const seen: boolean[] = []
    renderHook(() => {
      seen.push(useShareCandidates('conversation', RESOURCE_ID, true).loading)
    })
    expect(seen[0]).toBe(true)
    await tick(0)
    expect(seen.at(-1)).toBe(false)
  })
})
