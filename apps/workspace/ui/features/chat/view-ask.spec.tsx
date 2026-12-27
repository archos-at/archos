import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test-utils'
import { useHtmlViewAsk, type HtmlViewAsk } from '@/features/html-views/view-host'
import type { Conversation } from './types'
import { useChatStore } from './store'
import { ViewAskProvider } from './view-ask'

let ask: HtmlViewAsk | null = null
function Probe() {
  ask = useHtmlViewAsk()
  return null
}

const CONVERSATION = 'conv-1'

const show = (conversationId: string | null = CONVERSATION) =>
  render(
    <ViewAskProvider conversationId={conversationId}>
      <Probe />
    </ViewAskProvider>
  )

describe('ViewAskProvider', () => {
  const send = vi.fn()

  beforeEach(() => {
    useChatStore.setState({
      currentConversation: { id: CONVERSATION, messages: [] } as unknown as Conversation,
      composerPrefill: null,
      composerDrafts: {},
      chatSendFn: send,
    })
  })
  afterEach(() => {
    ask = null
    vi.clearAllMocks()
  })

  it('puts the proposed question into an empty composer and sends nothing', () => {
    show()
    let accepted = false
    act(() => {
      accepted = ask?.('Was bedeutet das für das 1. OG?') ?? false
    })

    expect(accepted).toBe(true)
    expect(useChatStore.getState().composerPrefill).toEqual({ text: 'Was bedeutet das für das 1. OG?' })
    expect(send).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('asks before it replaces a draft, and keeps the draft when the person says so', async () => {
    const user = userEvent.setup()
    useChatStore.setState({ composerDrafts: { [CONVERSATION]: 'mein Entwurf' } })
    show()

    act(() => {
      ask?.('Und im 2. OG?')
    })
    expect(useChatStore.getState().composerPrefill).toBeNull()
    expect(screen.getByRole('dialog')).toHaveTextContent('Und im 2. OG?')

    await user.click(screen.getByRole('button', { name: /keep draft/i }))
    expect(useChatStore.getState().composerPrefill).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('replaces the draft once the person confirms', async () => {
    const user = userEvent.setup()
    useChatStore.setState({ composerDrafts: { [CONVERSATION]: 'mein Entwurf' } })
    show()

    act(() => {
      ask?.('Und im 2. OG?')
    })
    await user.click(screen.getByTestId('view-ask-replace'))

    expect(useChatStore.getState().composerPrefill).toEqual({ text: 'Und im 2. OG?', replace: true })
    expect(send).not.toHaveBeenCalled()
  })

  it('declines a view of a conversation that is no longer the one shown', () => {
    show('conv-other')
    let accepted = true
    act(() => {
      accepted = ask?.('Frage') ?? true
    })
    expect(accepted).toBe(false)
    expect(useChatStore.getState().composerPrefill).toBeNull()
  })
})
