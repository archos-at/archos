// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/features/layout/store', () => ({
  useLayoutStore: { getState: () => ({ enabledDataSourceIds: [], availableDataSources: [], setEnabledDataSources: vi.fn() }) },
}))
vi.mock('@/features/documents/discard-session-resources', () => ({ discardSessionDocumentsResources: vi.fn() }))

const list = vi.hoisted(() => vi.fn())
const get = vi.hoisted(() => vi.fn())
vi.mock('@/adapters/api/conversations-client', () => ({
  conversationsClient: { list, get, listMessages: vi.fn().mockResolvedValue([]), newestFrameAge: vi.fn().mockResolvedValue(null) },
}))

import { useChatStore } from '../store'
import { CONVERSATION_LIST_PAGE } from '../lib/conversation-list-page'
import { linkedSession } from './server-sides'
import { forgetSideLoads } from './session-server-sync'

beforeEach(() => {
  forgetSideLoads()
  list.mockReset().mockResolvedValue([])
  get.mockReset().mockRejectedValue(new Error('Conversation not found'))
  useChatStore.setState({ currentUserId: 'u1', conversations: [], currentConversation: null, serverSides: {}, linkAsks: {} })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('a side’s chats are fetched once while fresh (ADR-0193, the rail’s switch)', () => {
  it('the switch’s warm-up, its hover and the page that lands ask once', async () => {
    const { loadServerConversations } = useChatStore.getState()
    await Promise.all([loadServerConversations('p1', 'project'), loadServerConversations('p1', 'project')])
    await loadServerConversations('p1', 'project')

    expect(list).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledWith('p1', 'project')
  })

  it('each side is its own fetch', async () => {
    const { loadServerConversations } = useChatStore.getState()
    await loadServerConversations(undefined, 'personal')
    await loadServerConversations('p1', 'project')

    expect(list.mock.calls).toEqual([
      [undefined, 'personal'],
      ['p1', 'project'],
    ])
  })

  it('a failed fetch is not remembered: the next ask fetches again', async () => {
    list.mockRejectedValueOnce(new Error('offline')).mockResolvedValue([])
    const { loadServerConversations } = useChatStore.getState()
    await loadServerConversations('p1', 'project')
    await loadServerConversations('p1', 'project')

    expect(list).toHaveBeenCalledTimes(2)
  })

  it('a fresh side is fetched again when the chat a link asks for is not in it', async () => {
    const { loadServerConversations } = useChatStore.getState()
    await loadServerConversations('p1', 'project')
    await loadServerConversations('p1', 'project', 's_new')

    expect(list).toHaveBeenCalledTimes(2)
  })

  it('a link’s ask joins the side’s fetch that began with it instead of racing it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_000)
    const { loadServerConversations } = useChatStore.getState()
    const first = loadServerConversations('p1', 'project')
    await loadServerConversations('p1', 'project', 's_new')
    await first

    expect(list).toHaveBeenCalledTimes(1)
  })

  it('a fetch that began before the linked chat existed answers late without it: the link waits for a fetch that lists it (QA, the document’s first question)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_000)
    let finishStale: (rows: unknown[]) => void = () => {}
    list
      .mockImplementationOnce(() => new Promise((resolve) => { finishStale = resolve }))
      .mockResolvedValueOnce([row('s_plan_c'), row('s_new')])
    const { loadServerConversations } = useChatStore.getState()
    const stale = loadServerConversations('p1', 'project')
    await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(1))

    vi.setSystemTime(1_095)
    const linked = loadServerConversations('p1', 'project', 's_new')
    expect(linkedSession(useChatStore.getState(), 'p1', 's_new')).toBe('asking')
    finishStale([row('s_plan_c')])
    await stale
    expect(linkedSession(useChatStore.getState(), 'p1', 's_new')).toBe('asking')
    await linked

    expect(list).toHaveBeenCalledTimes(2)
    expect(linkedSession(useChatStore.getState(), 'p1', 's_new')).toBe('listed')
  })

  it('a link the side’s listing still lacks after a fetch that began with it is gone', async () => {
    const { loadServerConversations } = useChatStore.getState()
    list.mockResolvedValue([row('s_plan_c')])
    get.mockRejectedValue(new Error('Conversation not found'))
    await loadServerConversations('p1', 'project', 's_deleted')

    expect(list).toHaveBeenCalledTimes(1)
    expect(linkedSession(useChatStore.getState(), 'p1', 's_deleted')).toBe('gone')
  })

  describe('a link on a side with more chats than one listing holds', () => {
    const fullPage = Array.from({ length: CONVERSATION_LIST_PAGE }, (_, n) => row(`s_${n}`))
    const link = () => linkedSession(useChatStore.getState(), 'p1', 's_old')
    const follow = () => useChatStore.getState().loadServerConversations('p1', 'project', 's_old')
    const held = () => useChatStore.getState().conversations.some((c) => c.id === 's_old')

    it('fetches the chat itself before calling it gone, and opens it', async () => {
      list.mockResolvedValue(fullPage)
      let answer: (found: unknown) => void = () => {}
      get.mockReturnValue(new Promise((resolve) => { answer = resolve }))
      const followed = follow()
      await vi.waitFor(() => expect(get).toHaveBeenCalledWith('s_old'))
      expect(link()).toBe('asking')
      answer(row('s_old'))
      await followed

      expect(link()).toBe('listed')
      expect(held()).toBe(true)
      forgetSideLoads()
      await useChatStore.getState().loadServerConversations('p1', 'project')
      expect(link()).toBe('listed')
      expect(held()).toBe(true)
    })

    it.each([
      ['the server does not have it', () => get.mockRejectedValue(new Error('Conversation not found'))],
      ['it belongs to another project', () => get.mockResolvedValue({ ...row('s_old'), projectId: 'p2' })],
    ])('is gone when %s', async (_case, arrange) => {
      list.mockResolvedValue(fullPage)
      arrange()
      await follow()

      expect(link()).toBe('gone')
      expect(held()).toBe(false)
    })
  })

  it('a chat no listing carries, a run’s own, opens from its link and stays through the next listing', async () => {
    const RUN_CHAT = 's_0e1b2c3d_1111_4111_8111_111111111111'
    const held = () => useChatStore.getState().conversations.some((c) => c.id === RUN_CHAT)
    list.mockResolvedValue([row('s_plan_c')])
    get.mockResolvedValue({ ...row(RUN_CHAT), jobId: 'job-1' })
    const { loadServerConversations } = useChatStore.getState()
    await loadServerConversations('p1', 'project', RUN_CHAT)
    expect(linkedSession(useChatStore.getState(), 'p1', RUN_CHAT)).toBe('listed')

    forgetSideLoads()
    await loadServerConversations('p1', 'project')
    expect(held()).toBe(true)

    useChatStore.setState({ conversations: [] })
    await loadServerConversations('p1', 'project', RUN_CHAT)
    expect(held()).toBe(true)
  })

  it('a link whose side cannot be listed is tried once more, then given up as before', async () => {
    list.mockRejectedValue(new Error('offline'))
    const { loadServerConversations } = useChatStore.getState()
    await loadServerConversations('p1', 'project', 's_new')

    expect(list).toHaveBeenCalledTimes(2)
    expect(linkedSession(useChatStore.getState(), 'p1', 's_new')).toBe('gone')
  })

  it('a slower, older fetch never overwrites the side’s newer listing', async () => {
    let finishOld: (rows: unknown[]) => void = () => {}
    list
      .mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve }))
      .mockResolvedValueOnce([row('s_new')])
    const { loadServerConversations } = useChatStore.getState()
    const old = loadServerConversations('p1', 'project')
    forgetSideLoads()
    await loadServerConversations('p1', 'project')
    finishOld([])
    await old

    expect(useChatStore.getState().serverSides['project:p1']?.ids).toEqual(['s_new'])
  })

  it('another person’s sign-in leaves their list unloaded until their own fetch answers', async () => {
    const { loadServerConversations, setCurrentUser } = useChatStore.getState()
    setCurrentUser('u1')
    await loadServerConversations(undefined, 'personal')
    expect(useChatStore.getState().serverConversationsLoaded).toBe(true)

    let finishOld: (rows: unknown[]) => void = () => {}
    list.mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve }))
    const old = loadServerConversations('p1', 'project')
    await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(2))
    setCurrentUser('u2')
    expect(useChatStore.getState().serverConversationsLoaded).toBe(false)
    finishOld([])
    await old
    expect(useChatStore.getState().serverConversationsLoaded).toBe(false)

    await loadServerConversations(undefined, 'personal')
    expect(useChatStore.getState().serverConversationsLoaded).toBe(true)
  })

  it('the other side’s warm-up answering first does not mark the list loaded while the linked side still loads', async () => {
    let finishLinked: (rows: unknown[]) => void = () => {}
    list.mockImplementationOnce(() => new Promise((resolve) => { finishLinked = resolve })).mockResolvedValue([])
    useChatStore.setState({ serverConversationsLoaded: false })
    const { loadServerConversations } = useChatStore.getState()
    const linked = loadServerConversations('p1', 'project', 's_linked')
    await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(1))
    await loadServerConversations(undefined, 'personal')
    expect(useChatStore.getState().serverConversationsLoaded).toBe(false)

    finishLinked([row('s_linked')])
    await linked
    expect(useChatStore.getState().serverConversationsLoaded).toBe(true)
  })

  it('two sides answering in the same tick still mark the list loaded', async () => {
    useChatStore.setState({ serverConversationsLoaded: false })
    const { loadServerConversations } = useChatStore.getState()
    await Promise.all([loadServerConversations(undefined, 'personal'), loadServerConversations('p1', 'project')])

    expect(useChatStore.getState().serverConversationsLoaded).toBe(true)
  })

  it('a chat kept in the browser but missing from the side’s listing fetches the side again', async () => {
    const { loadServerConversations } = useChatStore.getState()
    await loadServerConversations('p1', 'project')
    useChatStore.setState({ conversations: [{ id: 's_kept', userId: 'u1', projectId: 'p1', title: 'Plan', messages: [], createdAt: new Date(), updatedAt: new Date() }] })
    await loadServerConversations('p1', 'project', 's_kept')

    expect(list).toHaveBeenCalledTimes(2)
  })

  it('another person signing in on the same tab fetches their sides afresh', async () => {
    const { loadServerConversations, setCurrentUser } = useChatStore.getState()
    setCurrentUser('u1')
    await loadServerConversations(undefined, 'personal')
    setCurrentUser(null)
    setCurrentUser('u2')
    expect(useChatStore.getState().serverSides).toEqual({})
    await loadServerConversations(undefined, 'personal')

    expect(list).toHaveBeenCalledTimes(2)
  })

  it('signing in after a load without a person keeps the sides already asked for', async () => {
    const { loadServerConversations, setCurrentUser } = useChatStore.getState()
    setCurrentUser(null)
    await loadServerConversations(undefined, 'personal')
    setCurrentUser('u1')
    await loadServerConversations(undefined, 'personal')

    expect(list).toHaveBeenCalledTimes(1)
  })
})

function row(id: string) {
  const at = new Date().toISOString()
  return { id, title: 'Plan', projectId: 'p1', createdAt: at, updatedAt: at }
}
