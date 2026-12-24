import { act, fireEvent, render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { server } from '@/mocks/server'
import { markConversationOnServer } from '@/features/chat/conversation-on-server'
import { useChatStore } from '@/features/chat/store'
import type { ChatMessage } from '@/features/chat/types'
import { drive, serveApply, serveConnector, serveSettings, settings, shareCall, SUMMARY } from '@/features/cards/components/connector-call-test-kit'
import { decidedByAnna, PROPOSAL_ID, requests, resetKit, serve, startRecording } from '@/features/cards/components/proposal-test-kit'
import { resetDecidedProposals } from '@/features/cards/decided-proposals'
import { InputArea } from './InputArea'

vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({
    authRequired: true,
    fileUpload: {
      acceptedTypes: '.pdf,.docx',
      acceptedMimeTypes: ['application/pdf'],
      maxTotalSizeMB: 100,
      maxFileSize: 100 * 1024 * 1024,
      maxTotalSize: 100 * 1024 * 1024,
      maxFileCount: 10,
    },
  }),
}))

const respond = vi.fn()
const sendMessage = vi.fn()
vi.mock('@/features/chat', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/chat')>()),
  useWebSocketChat: () => ({
    sendMessage,
    isLoading: false,
    respondToInteraction: respond,
    pendingInteraction: null,
    noteSendIntent: vi.fn(),
  }),
}))

vi.mock('@/features/documents', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/documents')>()),
  useFileUpload: () => ({
    sessionFiles: [],
    uploadFiles: vi.fn(),
    deleteFile: vi.fn(),
    retryFile: vi.fn(),
    isUploading: false,
    error: null,
    clearError: vi.fn(),
  }),
}))

const now = new Date()
const earlier = new Date(now.getTime() - 60_000)
const QUESTION = { id: 'q1', role: 'user', messageType: 'user', content: 'Share the plan', timestamp: earlier } as ChatMessage
const APPROVAL = {
  id: 'm1',
  role: 'assistant',
  messageType: 'prompt',
  content: SUMMARY,
  promptId: 'p1',
  promptInputType: 'text',
  promptProposalId: PROPOSAL_ID,
  timestamp: now,
} as ChatMessage
const REPLY_TO = { turnId: 'm1', interactionId: 'p1', input: 'text' }

const chatWith = (messages: ChatMessage[]): void => {
  const chat = { id: 's_1', userId: 'u1', projectId: null, title: 'Plan', messages, createdAt: now, updatedAt: now }
  useChatStore.setState({ currentUserId: 'u1', conversations: [chat], currentConversation: chat, turns: {}, resumableTurn: null, isRecoveryPending: false })
}
const ask = (extra: Partial<ChatMessage> = {}): void => chatWith([QUESTION, { ...APPROVAL, ...extra }])

const serveChat = (promptState?: { response: string; respondedAt: string }) =>
  server.use(
    http.get('/api/conversations/s_1/messages', () =>
      HttpResponse.json({
        nextCursor: null,
        messages: [
          { id: 'q1', role: 'user', content: 'Share the plan', createdAt: earlier.toISOString(), metadata: { messageType: 'user' } },
          {
            id: 'm1',
            role: 'assistant',
            content: SUMMARY,
            createdAt: now.toISOString(),
            metadata: { messageType: 'prompt', prompt: { promptId: 'p1', promptInputType: 'text', promptProposalId: PROPOSAL_ID }, promptState },
          },
        ],
      })
    )
  )

const show = () => render(<InputArea isAuthenticated connectionMode="sse" />)
const panel = () => screen.getByTestId('connector-approval')
const button = async (name: RegExp) => {
  await screen.findByTestId('connector-approval')
  return screen.findByRole('button', { name })
}
const writing = () => screen.getByTestId('composer-writing')
const decisions = () => requests.filter((line) => line.startsWith('POST') || line.startsWith('PUT'))

/** The panel ignores a yes in the first moment; this lets that moment pass. */
const looked = async (): Promise<void> => {
  await button(/^Allow once/)
  await waitFor(() => expect(screen.getByRole('button', { name: /^Allow once/ })).not.toHaveAttribute('aria-disabled'))
  const clock = performance.now()
  vi.spyOn(performance, 'now').mockReturnValue(clock + 5000)
}

beforeEach(() => {
  respond.mockReset()
  sendMessage.mockReset()
  settings.length = 0
  resetDecidedProposals()
  useChatStore.setState({ composerDrafts: {} })
  markConversationOnServer('s_1')
  startRecording()
  serve(shareCall())
  serveConnector(drive())
  serveApply([{ label: SUMMARY, ok: true }])
  server.use(http.post(`/api/proposals/${PROPOSAL_ID}/dismiss`, () => HttpResponse.json({ proposal: shareCall(undefined, decidedByAnna('dismissed')) })))
})
afterEach(() => {
  vi.restoreAllMocks()
  resetKit()
})

describe('a connector call the agent waits for', () => {
  test('stands in place of the message field and says what goes where', async () => {
    ask()
    show()
    expect(await screen.findByRole('heading', { name: /wants to use Share file in Google Drive$/ })).toBeInTheDocument()
    expect(within(panel()).getByText('f-1')).toBeInTheDocument()
    expect(within(panel()).getByTestId('connector-call-leaves')).toHaveTextContent(/Google Drive.*your own account/)
    expect(writing()).toHaveClass('hidden')
    expect(within(panel()).queryByRole('textbox')).toBeNull()
  })

  test('allowed once: the call runs first, then the work goes on, once', async () => {
    const user = userEvent.setup()
    ask()
    show()
    await looked()
    respond.mockImplementation(() => expect(decisions()).toEqual([`POST /api/proposals/${PROPOSAL_ID}/apply`]))
    await user.click(await button(/^Allow once/))
    await waitFor(() => expect(respond).toHaveBeenCalledExactlyOnceWith('Allowed once', REPLY_TO))
    expect(settings).toEqual([])
  })

  test('allowed for good: the setting is kept before the call runs', async () => {
    const user = userEvent.setup()
    serveSettings()
    ask()
    show()
    await looked()
    await user.click(await button(/^Always allow/))
    await waitFor(() => expect(respond).toHaveBeenCalledExactlyOnceWith('Always allowed', REPLY_TO))
    expect(settings).toHaveLength(1)
    expect(decisions().at(-1)).toBe(`POST /api/proposals/${PROPOSAL_ID}/apply`)
  })

  test('Escape says no, and the work goes on without the call', async () => {
    const user = userEvent.setup()
    ask()
    show()
    expect(await button(/^Decline/)).toHaveAttribute('aria-keyshortcuts', 'Escape')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(respond).toHaveBeenCalledExactlyOnceWith('Declined', REPLY_TO))
    expect(decisions()).toEqual([`POST /api/proposals/${PROPOSAL_ID}/dismiss`])
  })

  test('Enter meant for the message field allows nothing, and the draft comes back', async () => {
    const user = userEvent.setup()
    chatWith([QUESTION])
    show()
    await user.type(screen.getByRole('textbox'), 'And the section')
    act(() => ask())
    await looked()
    expect(panel()).toHaveFocus()
    await user.keyboard('{Enter} {Enter}')
    expect(decisions()).toEqual([])
    expect(sendMessage).not.toHaveBeenCalled()

    act(() => chatWith([QUESTION]))
    expect(writing()).not.toHaveClass('hidden')
    expect(screen.getByRole('textbox')).toHaveValue('And the section')
  })

  test('leaves the focus alone where the person was not writing', async () => {
    ask()
    show()
    await button(/^Allow once/)
    expect(document.body).toHaveFocus()
  })

  describe('once it is decided', () => {
    const decideWith = async (press: (decline: HTMLElement) => Promise<void>): Promise<void> => {
      vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({ matches: query === '(pointer: fine)', media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList)
      ask()
      show()
      await looked()
      await press(await button(/^Decline/))
      await waitFor(() => expect(respond).toHaveBeenCalledOnce())
    }
    const goesOn = (): void => act(() => chatWith([QUESTION]))

    test('the message field has the focus, though the pressed button is gone', async () => {
      const user = userEvent.setup()
      await decideWith((decline) => user.click(decline))
      goesOn()
      await waitFor(() => expect(screen.getByRole('textbox')).toHaveFocus())
    })

    test('a person who went on to something else keeps their place', async () => {
      const user = userEvent.setup()
      const elsewhere = document.body.appendChild(document.createElement('p'))
      await decideWith((decline) => user.click(decline))
      await user.click(elsewhere)
      goesOn()
      await new Promise((resolve) => requestAnimationFrame(resolve))
      expect(document.body).toHaveFocus()
      elsewhere.remove()
    })
  })

  test('a press aimed at what stood here a moment ago allows nothing', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(1000)
    ask()
    show()
    fireEvent.click(await button(/^Allow once/))
    expect(decisions()).toEqual([])
  })

  test('says that the call runs, with every button off', async () => {
    let finish: () => void = () => undefined
    server.use(
      http.post(`/api/proposals/${PROPOSAL_ID}/apply`, async () => {
        await new Promise<void>((resolve) => (finish = resolve))
        return HttpResponse.json({ proposal: shareCall(undefined, decidedByAnna('applied')) })
      })
    )
    ask()
    show()
    await looked()
    fireEvent.click(await button(/^Allow once/))
    await waitFor(() => expect(decisions()).toHaveLength(1))
    for (const each of within(panel()).getAllByRole('button')) expect(each).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(within(panel()).getByRole('button', { name: /^Decline/ }))
    fireEvent.keyDown(document.body, { key: 'Escape' })
    finish()
    await waitFor(() => expect(respond).toHaveBeenCalledOnce())
    expect(decisions()).toHaveLength(1)
  })

  test('says so when the decision did not arrive, and asks again', async () => {
    server.use(http.post(`/api/proposals/${PROPOSAL_ID}/apply`, () => HttpResponse.json({ error: 'down' }, { status: 502 })))
    ask()
    show()
    await looked()
    fireEvent.click(await button(/^Allow once/))
    expect(await within(panel()).findByRole('alert')).toHaveTextContent('Your decision could not be sent.')
    expect(respond).not.toHaveBeenCalled()
    expect(await button(/^Allow once/)).not.toHaveAttribute('aria-disabled')
  })
})

describe('a call decided somewhere else', () => {
  test('goes on by itself, once', async () => {
    serve(shareCall(undefined, decidedByAnna('applied', [{ label: SUMMARY, ok: true }])))
    serveChat()
    ask()
    const { rerender } = show()
    await waitFor(() => expect(respond).toHaveBeenCalledExactlyOnceWith('Allowed once', REPLY_TO))
    rerender(<InputArea isAuthenticated connectionMode="sse" />)
    expect(respond).toHaveBeenCalledOnce()
    expect(decisions()).toEqual([])
  })

  test('sends nothing where another browser already went on', async () => {
    serve(shareCall(undefined, decidedByAnna('dismissed')))
    serveChat({ response: 'Declined', respondedAt: now.toISOString() })
    ask()
    show()
    await waitFor(() => expect(requests).toContain('GET /api/conversations/s_1/messages'))
    await waitFor(() => expect(useChatStore.getState().currentConversation?.messages.at(-1)?.isPromptResponded).toBe(true))
    expect(respond).not.toHaveBeenCalled()
  })

  test('offers to go on when the chat could not be asked, and never asks to decide again', async () => {
    serve(shareCall(undefined, decidedByAnna('applied')))
    server.use(http.get('/api/conversations/s_1/messages', () => HttpResponse.json({ error: 'down' }, { status: 502 })))
    ask()
    show()
    const goOn = await button(/^Go on/)
    expect(within(panel()).queryByRole('button', { name: /Allow|Decline/ })).toBeNull()
    expect(writing()).not.toHaveClass('hidden')

    serveChat()
    fireEvent.click(goOn)
    await waitFor(() => expect(respond).toHaveBeenCalledExactlyOnceWith('Allowed once', REPLY_TO))
  })
})

describe('when the person cannot decide here', () => {
  test('a decision no work followed is taken up again with its own words', async () => {
    serveChat({ response: 'Always allowed', respondedAt: now.toISOString() })
    ask({ isPromptResponded: true, promptResponse: 'Always allowed', promptRespondedAt: now.toISOString() })
    show()
    fireEvent.click(await button(/^Go on/))
    await waitFor(() => expect(respond).toHaveBeenCalledExactlyOnceWith('Always allowed', REPLY_TO))
  })

  test('a call that cannot be read leaves the message field, with a way to try again', async () => {
    server.use(http.get(`/api/proposals/${PROPOSAL_ID}`, () => HttpResponse.json({ error: 'down' }, { status: 502 })))
    ask()
    show()
    const retry = await button(/^Try again/)
    expect(writing()).not.toHaveClass('hidden')
    serve(shareCall())
    fireEvent.click(retry)
    expect(await button(/^Allow once/)).toBeInTheDocument()
    expect(writing()).toHaveClass('hidden')
  })

  test('somebody else’s approval is not put to this person', () => {
    ask({ promptFor: 'u2' })
    show()
    expect(screen.queryByTestId('connector-approval')).toBeNull()
    expect(writing()).not.toHaveClass('hidden')
  })
})
