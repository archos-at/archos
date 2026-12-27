/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { markConversationMinted, markConversationOnServer, resetConversationsOnServer } from '../conversation-on-server'
import { afterConnectorChoicesSaved, chooseConnector, isConnectorOn, resetConnectorChoices, useConnectorChoices } from './connector-choices'
import { recordCreatedTemporary, recordCreateFailed, recordCreateStarted, resetCreatedTemporary } from './temporary-created'

const DRIVE = '3c2b1a0f-9e8d-4c7b-a6f5-4e3d2c1b0a9f'
const NOTION = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d'
const fetchMock = vi.fn()

const stateWith = (off: readonly string[]) =>
  Response.json({ connectors: [DRIVE, NOTION].map((id) => ({ id, name: id, icon: null, on: !off.includes(id) })) })
const sent = (): unknown[] => fetchMock.mock.calls.map(([path, init]) => [path, JSON.parse((init as { body: string }).body)])
const isOn = (conversationId: string | null, id: string): boolean => isConnectorOn(useConnectorChoices.getState(), conversationId, id)

function created(conversationId: string): void {
  recordCreatedTemporary(conversationId, false)
  markConversationOnServer(conversationId)
}

const turn = (isWanted = true) => ({ start: vi.fn(), hold: vi.fn(), isWanted: () => isWanted })

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
  resetConnectorChoices()
  resetConversationsOnServer()
  resetCreatedTemporary()
})

describe('a connector switched before the chat exists', () => {
  it('stays here, goes to the chat that is created next, and holds its first question until it is stored', async () => {
    await expect(chooseConnector(null, DRIVE, false)).resolves.toBe('kept')
    markConversationMinted('c-1')
    expect(isOn('c-1', DRIVE)).toBe(false)
    expect(isOn('c-1', NOTION)).toBe(true)

    const first = turn()
    afterConnectorChoicesSaved('c-1', first)
    recordCreateStarted('c-1', false)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(first.start).not.toHaveBeenCalled()

    let answer!: (response: Response) => void
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => (answer = resolve)))
    created('c-1')
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(sent()).toEqual([['/api/conversations/c-1/connectors', { connectorId: DRIVE, on: false }]])
    expect(first.start).not.toHaveBeenCalled()

    answer(stateWith([DRIVE]))
    await vi.waitFor(() => expect(first.start).toHaveBeenCalledTimes(1))
    expect(first.hold).not.toHaveBeenCalled()
    expect(isOn('c-1', DRIVE)).toBe(false)
  })

  it('belongs to that one chat: the next new chat and older chats start as they were', async () => {
    await chooseConnector(null, DRIVE, false)
    recordCreateStarted('c-1', false)
    markConversationMinted('c-2')

    expect(isOn('c-2', DRIVE)).toBe(true)
    expect(isOn('older', DRIVE)).toBe(true)
    expect(isOn(null, DRIVE)).toBe(true)
  })

  it('does not start the question when the chat could not be created', async () => {
    markConversationMinted('c-1')
    await chooseConnector('c-1', DRIVE, false)
    const first = turn()
    afterConnectorChoicesSaved('c-1', first)
    recordCreateFailed('c-1')

    await vi.waitFor(() => expect(first.hold).toHaveBeenCalledTimes(1))
    expect(first.start).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('a connector switched in a chat the server holds', () => {
  it('is sent at once', async () => {
    fetchMock.mockResolvedValueOnce(stateWith([DRIVE]))
    await expect(chooseConnector('c-1', DRIVE, false)).resolves.toBe('saved')
    expect(sent()).toEqual([['/api/conversations/c-1/connectors', { connectorId: DRIVE, on: false }]])
    expect(isOn('c-1', DRIVE)).toBe(false)
  })

  it('that was not saved is kept, holds the next question and is sent again before it', async () => {
    fetchMock.mockResolvedValue(new Response('down', { status: 502 }))
    await expect(chooseConnector('c-1', DRIVE, false)).resolves.toBe('not-saved')
    expect(isOn('c-1', DRIVE)).toBe(false)

    const held = turn()
    afterConnectorChoicesSaved('c-1', held)
    await vi.waitFor(() => expect(held.hold).toHaveBeenCalledTimes(1))
    expect(held.start).not.toHaveBeenCalled()

    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(stateWith([DRIVE]))
    const next = turn()
    afterConnectorChoicesSaved('c-1', next)
    await vi.waitFor(() => expect(next.start).toHaveBeenCalledTimes(1))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('switched back and forth ends as the person left it, on the server too', async () => {
    const answers: ((response: Response) => void)[] = []
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => answers.push(resolve)))
    const off = chooseConnector('c-1', DRIVE, false)
    const on = chooseConnector('c-1', DRIVE, true)
    answers[0](stateWith([DRIVE]))
    await vi.waitFor(() => expect(answers).toHaveLength(2))
    answers[1](stateWith([]))
    await Promise.all([off, on])

    expect(sent().map((call) => (call as [string, { on: boolean }])[1].on)).toEqual([false, true])
    expect(isOn('c-1', DRIVE)).toBe(true)
  })

  it('that the server refuses shows what the server holds and holds no question back', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ error: 'gone', code: 'NOT_FOUND' }, { status: 404 }))
    await expect(chooseConnector('c-1', DRIVE, false)).resolves.toBe('refused')
    expect(isOn('c-1', DRIVE)).toBe(true)

    const next = turn()
    afterConnectorChoicesSaved('c-1', next)
    expect(next.start).toHaveBeenCalledTimes(1)
  })
})

describe('the question that waits', () => {
  it('never starts after the person stopped it', async () => {
    fetchMock.mockResolvedValue(stateWith([DRIVE]))
    void chooseConnector('c-1', DRIVE, false)
    const stopped = turn(false)
    const other = turn()
    afterConnectorChoicesSaved('c-1', stopped)
    afterConnectorChoicesSaved('c-1', other)

    await vi.waitFor(() => expect(other.start).toHaveBeenCalledTimes(1))
    expect(stopped.start).not.toHaveBeenCalled()
    expect(stopped.hold).not.toHaveBeenCalled()
  })

  it('starts at once where nothing was switched', () => {
    const plain = turn()
    afterConnectorChoicesSaved('c-1', plain)
    expect(plain.start).toHaveBeenCalledTimes(1)
  })
})
