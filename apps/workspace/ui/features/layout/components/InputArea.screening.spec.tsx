import { act, render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, vi, describe, test, expect, beforeEach } from 'vitest'
import {
  SUGGESTED_SCREENING_POLICY,
  type UploadScreeningPolicy,
} from '@/lib/upload-screening/policy'
import type { DictationButtonProps } from '@/features/dictation'
import { useChatStore } from '@/features/chat/store'
import { InputArea } from './InputArea'
import { PRODUCT_NAME } from '@/lib/brand'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), message: vi.fn() } }))

vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({
    authRequired: true,
    fileUpload: {
      acceptedTypes: '.pdf,.docx,.txt,.md',
      acceptedMimeTypes: ['application/pdf', 'text/plain', 'text/markdown'],
      maxFileSize: 100 * 1024 * 1024,
      maxTotalSize: 100 * 1024 * 1024,
      maxFileCount: 10,
    },
  }),
}))

const mockSendMessage = vi.fn()
const mockRespondToInteraction = vi.fn()
const interaction: { pending: unknown } = { pending: null }
vi.mock('@/features/chat', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/chat')>()
  return {
    ...actual,
    useWebSocketChat: () => ({
      sendMessage: mockSendMessage,
      isLoading: false,
      respondToInteraction: mockRespondToInteraction,
      pendingInteraction: interaction.pending,
      noteSendIntent: vi.fn(),
    }),
  }
})

const policy: { current: UploadScreeningPolicy } = { current: SUGGESTED_SCREENING_POLICY }
vi.mock('@/adapters/api/upload-screening-policy', () => ({
  loadUploadScreeningPolicy: vi.fn(async () => policy.current),
}))

const IBAN = 'AT61 1904 3002 3457 3201'

vi.mock('@/features/dictation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/dictation')>()),
  DictationButton: ({ onTranscript }: DictationButtonProps) => (
    <button type="button" onClick={() => onTranscript(`Überweisung an ${IBAN}`)}>
      fake transcript
    </button>
  ),
}))

beforeEach(() => {
  mockSendMessage.mockReset()
  mockSendMessage.mockReturnValue(true)
  mockRespondToInteraction.mockReset()
  interaction.pending = null
  policy.current = SUGGESTED_SCREENING_POLICY
})

const composer = () => screen.getByRole('textbox')
const send = () => screen.getByRole('button', { name: /send message/i })

async function enter(user: ReturnType<typeof userEvent.setup>, text: string): Promise<void> {
  await user.click(composer())
  await user.paste(text)
}

describe('the composer screens a message against the office’s „Sensible Daten"', () => {
  test('a match is not sent: the composer names it, with a masked sample and never the value', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated connectionMode="sse" />)

    await enter(user, `Bitte überweise an ${IBAN}`)
    await user.click(send())

    const notice = await screen.findByTestId('chat-screening-notice')
    expect(notice).toHaveTextContent(
      'Contains an IBAN AT61 •••• •••• •••• 3201 (Sensitive data).'
    )
    expect(notice).toHaveTextContent('The model sees: “Bitte überweise an [IBAN entfernt]”')
    expect(notice).not.toHaveTextContent(IBAN)
    expect(mockSendMessage).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Send masked' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /unmasked|anyway/i })).not.toBeInTheDocument()
  })

  test('„Maskiert senden" sends the message with each match replaced', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated connectionMode="sse" />)

    await enter(user, `Lohnzettel für März, IBAN ${IBAN}`)
    await user.click(send())
    await user.click(await screen.findByRole('button', { name: 'Send masked' }))

    await waitFor(() => expect(mockSendMessage).toHaveBeenCalledTimes(1))
    expect(mockSendMessage).toHaveBeenCalledWith(
      '[Begriff entfernt] für März, IBAN [IBAN entfernt]'
    )
    expect(screen.queryByTestId('chat-screening-notice')).not.toBeInTheDocument()
    await waitFor(() => expect(composer()).toHaveValue(''))
  })

  describe('a question asked outside the composer', () => {
    const QUESTION = `Wer zahlt auf ${IBAN}?`
    const chat = { id: 's_asked', userId: 'u1', projectId: null, title: 'Neu', messages: [], createdAt: new Date(), updatedAt: new Date() }
    const ask = async (composerDrafts: Record<string, string> = {}) => {
      useChatStore.setState({ currentUserId: 'u1', conversations: [chat], currentConversation: chat, composerDrafts })
      render(<InputArea isAuthenticated connectionMode="sse" />)
      act(() => useChatStore.getState().askThroughComposer(QUESTION))
      await screen.findByTestId('chat-screening-notice')
    }
    afterEach(() => act(() => useChatStore.setState({ currentConversation: null, conversations: [], composerDrafts: {} })))

    test('stands in the field while it is held, so typing on does not lose it', async () => {
      await ask()
      expect(composer()).toHaveValue(QUESTION)

      await enter(userEvent.setup(), ' Bitte bald.')
      expect(screen.queryByTestId('chat-screening-notice')).not.toBeInTheDocument()
      expect(composer()).toHaveValue(`${QUESTION} Bitte bald.`)
    })

    test('stands before the draft of its chat, and „Bearbeiten" keeps both', async () => {
      await ask({ s_asked: 'Und die Stiege?' })
      await userEvent.setup().click(screen.getByRole('button', { name: 'Edit' }))
      expect(composer()).toHaveValue(`${QUESTION}\n\nUnd die Stiege?`)
      expect(mockSendMessage).not.toHaveBeenCalled()
    })

    test('goes out masked, once, and leaves the field empty', async () => {
      await ask()
      await userEvent.setup().click(screen.getByRole('button', { name: 'Send masked' }))
      await waitFor(() => expect(mockSendMessage).toHaveBeenCalledWith('Wer zahlt auf [IBAN entfernt]?'))
      expect(mockSendMessage).toHaveBeenCalledTimes(1)
      await waitFor(() => expect(composer()).toHaveValue(''))
    })
  })

  test('the notice stays with its chat: another chat neither shows it nor can send its text', async () => {
    const chat = (id: string) => ({ id, userId: 'u1', projectId: null, title: id, messages: [], createdAt: new Date(), updatedAt: new Date() })
    const first = chat('s_first')
    const second = chat('s_second')
    useChatStore.setState({ currentUserId: 'u1', conversations: [first, second], currentConversation: first })
    const user = userEvent.setup()
    render(<InputArea isAuthenticated connectionMode="sse" />)
    await enter(user, `Konto ${IBAN}`)
    await user.click(send())
    await screen.findByTestId('chat-screening-notice')

    act(() => useChatStore.setState({ currentConversation: second }))
    expect(screen.queryByTestId('chat-screening-notice')).not.toBeInTheDocument()

    act(() => useChatStore.setState({ currentConversation: first }))
    expect(await screen.findByTestId('chat-screening-notice')).toBeInTheDocument()
    expect(composer()).toHaveValue(`Konto ${IBAN}`)
    act(() => useChatStore.setState({ currentConversation: null, conversations: [], composerDrafts: {} }))
  })

  test('„Bearbeiten" sends nothing and leaves the text as typed', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated connectionMode="sse" />)

    await enter(user, `Konto ${IBAN}`)
    await user.click(send())
    await user.click(await screen.findByRole('button', { name: 'Edit' }))

    expect(screen.queryByTestId('chat-screening-notice')).not.toBeInTheDocument()
    expect(composer()).toHaveValue(`Konto ${IBAN}`)
    expect(mockSendMessage).not.toHaveBeenCalled()
  })

  test('editing the text retires the notice, and the edited text is screened afresh', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated connectionMode="sse" />)

    await enter(user, `Konto ${IBAN}`)
    await user.click(send())
    await screen.findByTestId('chat-screening-notice')
    await user.clear(composer())
    await enter(user, 'Konto siehe Rechnung')

    expect(screen.queryByTestId('chat-screening-notice')).not.toBeInTheDocument()
    await user.click(send())
    expect(mockSendMessage).toHaveBeenCalledWith('Konto siehe Rechnung')
  })

  test('a message with no match is sent unchanged, with no notice', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated connectionMode="sse" />)

    await enter(user, 'Wie breit muss die Stiege sein?')
    await user.click(send())

    expect(mockSendMessage).toHaveBeenCalledWith('Wie breit muss die Stiege sein?')
    expect(screen.queryByTestId('chat-screening-notice')).not.toBeInTheDocument()
  })

  test('an office that switched screening off sends the message unchanged', async () => {
    policy.current = { ...SUGGESTED_SCREENING_POLICY, enabled: false }
    const user = userEvent.setup()
    render(<InputArea isAuthenticated connectionMode="sse" />)
    await waitFor(async () => {
      const { loadUploadScreeningPolicy } = await import('@/adapters/api/upload-screening-policy')
      expect(loadUploadScreeningPolicy).toHaveBeenCalled()
    })

    await enter(user, `IBAN ${IBAN}`)
    await user.click(send())

    await waitFor(() => expect(mockSendMessage).toHaveBeenCalledWith(`IBAN ${IBAN}`))
    expect(screen.queryByTestId('chat-screening-notice')).not.toBeInTheDocument()
  })

  test('a dictated transcript is held at send like typed text, and the notice promises only the answering model', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated connectionMode="sse" />)

    await user.click(screen.getByRole('button', { name: 'fake transcript' }))
    expect(composer()).toHaveValue(`Überweisung an ${IBAN}`)
    await user.click(send())

    const notice = await screen.findByTestId('chat-screening-notice')
    expect(mockSendMessage).not.toHaveBeenCalled()
    expect(notice).toHaveTextContent(`${PRODUCT_NAME} does not send this to the answering model.`)
    await user.click(screen.getByRole('button', { name: 'Send masked' }))
    await waitFor(() =>
      expect(mockSendMessage).toHaveBeenCalledWith('Überweisung an [IBAN entfernt]')
    )
  })

  test("an answer to the agent's question is screened like a question", async () => {
    interaction.pending = { id: 'ask_01', content: { input_type: 'text', text: 'Welches Konto?' } }
    const user = userEvent.setup()
    render(<InputArea isAuthenticated connectionMode="sse" />)

    await enter(user, `Das Konto ${IBAN}`)
    await user.click(screen.getByRole('button', { name: /send response/i }))
    expect(mockRespondToInteraction).not.toHaveBeenCalled()
    await user.click(await screen.findByRole('button', { name: 'Send masked' }))

    await waitFor(() =>
      expect(mockRespondToInteraction).toHaveBeenCalledWith('Das Konto [IBAN entfernt]')
    )
  })
})
