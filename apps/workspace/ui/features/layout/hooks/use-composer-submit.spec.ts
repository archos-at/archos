import { useState } from 'react'
import { act, renderHook, waitFor } from '@/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { useWebSocketChat } from '@/features/chat'
import { useChatStore } from '@/features/chat/store'
import type { MaskedText } from '@/lib/upload-screening/content-screen'
import { useComposerSubmit } from './use-composer-submit'

const sendMessage = vi.fn()
const setScreeningHold = vi.fn()
const clean = (text: string): MaskedText => ({ text, findings: [] }) as unknown as MaskedText
const QUESTION = 'Welche Auflagen enthält „Baubescheid.pdf“?'

type Input = Parameters<typeof useComposerSubmit>[0]

function composer(overrides: Partial<Input> = {}, typed = '') {
  const base = {
    wsChat: { sendMessage, respondToInteraction: vi.fn(), noteSendIntent: vi.fn(), steer: vi.fn() } as unknown as ReturnType<typeof useWebSocketChat>,
    mentions: [],
    setMentions: vi.fn(),
    setMentionQuery: vi.fn(),
    canCollaborate: false,
    threadAwaitsHuman: false,
    currentConversationId: 'chat-open',
    arriving: false,
    disabled: false,
    steering: false,
    isResponseMode: false,
    questions: null,
    sendStops: false,
    pendingCount: 0,
    uploadFailed: false,
    isReady: () => false,
    heldForUpload: { held: null, holdForUpload: vi.fn(), release: vi.fn(), fileFailed: false, readyToSend: false } as unknown as Input['heldForUpload'],
    screeningHold: null,
    setScreeningHold,
    screenChat: clean,
    onStoppedTyping: vi.fn(),
    textareaRef: { current: null },
    sendControlSwappedAtRef: { current: 0 },
  }
  return renderHook(
    (changed: Partial<Input>) => {
      const [message, setMessage] = useState(typed)
      useComposerSubmit({ ...base, ...overrides, ...changed, message, setMessage })
      return message
    },
    { initialProps: {} }
  )
}

const ask = () => act(async () => useChatStore.getState().askThroughComposer(QUESTION))

describe('a question asked outside the composer', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sendMessage.mockReturnValue(true)
    useChatStore.setState({
      composerPrefill: null,
      filesToAttach: [],
      filesOnTheirWay: false,
      composerDrafts: {},
      currentConversation: { id: 'chat-open', messages: [] } as unknown as ReturnType<typeof useChatStore.getState>['currentConversation'],
    })
  })

  it('goes into the chat that is open, once, and leaves what is typed there alone', async () => {
    const { result } = composer({}, 'halber Satz')
    await ask()
    expect(sendMessage).toHaveBeenCalledTimes(1)
    expect(sendMessage).toHaveBeenCalledWith(QUESTION)
    expect(useChatStore.getState().currentConversation?.id).toBe('chat-open')
    expect(result.current).toBe('halber Satz')
  })

  it('waits for the chat to arrive', async () => {
    const { rerender } = composer({ arriving: true })
    await ask()
    expect(sendMessage).not.toHaveBeenCalled()
    rerender({ arriving: false })
    await waitFor(() => expect(sendMessage).toHaveBeenCalledWith(QUESTION))
  })

  it.each<[string, Partial<Input>]>([
    ['an answer still runs', { disabled: true }],
    ['the chat waits for an answer from the person', { isResponseMode: true }],
  ])('stands in the composer, behind what is typed, while %s', async (_, state) => {
    const { result } = composer(state, 'halber Satz')
    act(() => useChatStore.getState().setComposerDraft('chat-open', 'halber Satz'))
    await ask()
    expect(sendMessage).not.toHaveBeenCalled()
    expect(result.current).toContain(QUESTION)
    expect(result.current).toContain('halber Satz')
  })

  it('is held like a typed one while files for the chat are still read', async () => {
    const holdForUpload = vi.fn()
    composer({ pendingCount: 1, heldForUpload: { held: null, holdForUpload, release: vi.fn(), fileFailed: false, readyToSend: false } })
    await ask()
    expect(sendMessage).not.toHaveBeenCalled()
    expect(holdForUpload).toHaveBeenCalledWith({ text: QUESTION, mentions: [] })
  })

  it('waits for the files it speaks of, and is not sent when one of them failed', async () => {
    const { result, rerender } = composer()
    await act(async () => useChatStore.getState().askThroughComposer(QUESTION, [new File(['x'], 'Letter.docx')]))
    act(() => useChatStore.setState({ filesToAttach: [], filesOnTheirWay: true }))
    expect(sendMessage).not.toHaveBeenCalled()
    rerender({ uploadFailed: true })
    act(() => useChatStore.getState().setFilesOnTheirWay(false))
    expect(sendMessage).not.toHaveBeenCalled()
    expect(result.current).toBe(QUESTION)
  })

  it('goes out in a chat where some earlier file had failed', async () => {
    composer({ uploadFailed: true })
    await ask()
    expect(sendMessage).toHaveBeenCalledWith(QUESTION)
  })

  it('stands in the composer when the chat refuses it', async () => {
    sendMessage.mockReturnValue(false)
    const { result } = composer()
    await ask()
    await waitFor(() => expect(result.current).toBe(QUESTION))
  })

  it('is held like a typed one, in the composer, when it names personal data', async () => {
    const { result } = composer({ screenChat: (text) => ({ text, findings: [{}] }) as unknown as MaskedText })
    await ask()
    expect(sendMessage).not.toHaveBeenCalled()
    expect(result.current).toBe(QUESTION)
    expect(setScreeningHold).toHaveBeenCalledWith({ masked: { text: QUESTION, findings: [{}] } })
  })
})
