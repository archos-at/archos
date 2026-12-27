import { act, fireEvent, render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { StoredQuestion } from '@/lib/conversations/message-prompt'
import { useChatStore } from '@/features/chat/store'
import { useQuestionProgress } from '@/features/chat/hooks/question-progress'
import { AskedQuestions } from '@/features/chat'
import type { ChatMessage } from '@/features/chat/types'
import { InputArea } from './InputArea'

const answerLater = vi.hoisted(() => ({ current: null as null | (() => void) }))
vi.mock('@/features/runs/hooks/use-answer-later', () => ({ useAnswerLater: () => answerLater.current }))
vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({
    authRequired: true,
    fileUpload: {
      acceptedTypes: '.pdf,.docx',
      acceptedMimeTypes: ['application/pdf'],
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

const upload = vi.hoisted(() => ({ files: [] as { id: string; fileName: string; status: string }[], uploadFiles: vi.fn() }))
vi.mock('@/features/documents', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/documents')>()),
  useFileUpload: () => ({
    sessionFiles: upload.files,
    uploadFiles: upload.uploadFiles,
    deleteFile: vi.fn(),
    retryFile: vi.fn(),
    isUploading: upload.files.some((file) => file.status === 'uploading'),
    error: null,
    clearError: vi.fn(),
  }),
}))

const COLOR: StoredQuestion = {
  question: 'Which colour carries the office?',
  header: 'Colour',
  options: [{ label: 'Navy', description: 'From the letterhead', colors: ['#1d2b3a'] }, { label: 'Green' }],
}
const USES: StoredQuestion = {
  question: 'What do you send out most?',
  options: [{ label: 'Reports' }, { label: 'Slides' }, { label: 'Letters' }],
  multiSelect: true,
}
const FILE: StoredQuestion = { question: 'Is there a Word file that looks right?', options: [], takesFile: true }

const ask = (questions: StoredQuestion[], extra: Partial<ChatMessage> = {}): void => {
  const now = new Date()
  const message = {
    id: 'm1',
    role: 'assistant',
    content: '',
    timestamp: now,
    messageType: 'prompt',
    promptId: 'p1',
    promptQuestions: questions,
    ...extra,
  } as ChatMessage
  const chat = { id: 's_1', userId: 'u1', projectId: null, title: 'Look', messages: [message], createdAt: now, updatedAt: now }
  useChatStore.setState({ currentUserId: 'u1', conversations: [chat], currentConversation: chat, isStreaming: false })
}

const show = () => render(<InputArea isAuthenticated connectionMode="sse" />)
const panel = () => screen.getByTestId('agent-questions')
const row = (name: RegExp) => within(panel()).getByRole('button', { name })
const send = () => screen.getByRole('button', { name: /^send/i })

beforeEach(() => {
  answerLater.current = null
  respond.mockReset()
  sendMessage.mockReset()
  upload.uploadFiles.mockReset()
  upload.files = []
  useQuestionProgress.setState({ open: {} })
  useChatStore.setState({ composerDrafts: {} })
})

describe('the agent’s questions on the composer', () => {
  test('one at a time, picked, written and changed, and sent as one answer', async () => {
    const user = userEvent.setup()
    ask([COLOR, USES])
    show()
    expect(panel()).toHaveTextContent('1 of 2')

    await user.click(row(/Navy/))
    expect(panel()).toHaveTextContent(USES.question)
    await user.click(row(/Reports/))
    await user.click(row(/Slides/))
    expect(row(/Slides/)).toHaveAttribute('aria-pressed', 'true')
    await user.type(screen.getByRole('textbox'), 'site signs')

    await user.click(screen.getByRole('button', { name: 'Previous question' }))
    expect(row(/Navy/)).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('textbox')).toHaveValue('')
    await user.click(row(/Green/))
    expect(screen.getByRole('textbox')).toHaveValue('site signs')
    expect(respond).not.toHaveBeenCalled()

    await user.click(send())
    expect(respond).toHaveBeenCalledExactlyOnceWith(
      `${COLOR.question}\nGreen\n\n${USES.question}\nReports, Slides, site signs`
    )
    expect(sendMessage).not.toHaveBeenCalled()
  })

  test('own words on Enter replace a single pick', async () => {
    const user = userEvent.setup()
    ask([COLOR])
    show()
    await user.type(screen.getByRole('textbox'), 'Brick red{Enter}')
    await waitFor(() => expect(respond).toHaveBeenCalledExactlyOnceWith(`${COLOR.question}\nBrick red`))
  })

  test('a number picks its answer, but types in the field', async () => {
    const user = userEvent.setup()
    ask([COLOR])
    show()
    await user.type(screen.getByRole('textbox'), '2')
    expect(respond).not.toHaveBeenCalled()
    await user.clear(screen.getByRole('textbox'))
    row(/Navy/).focus()
    await user.keyboard('2')
    expect(respond).toHaveBeenCalledExactlyOnceWith(`${COLOR.question}\nGreen`)
  })

  test('a skipped question is left to the agent, and closing leaves the rest', async () => {
    const user = userEvent.setup()
    ask([COLOR, USES, FILE])
    show()
    await user.click(screen.getByRole('button', { name: 'Skip' }))
    await user.click(row(/Letters/))
    await user.click(screen.getByRole('button', { name: /^Leave all questions/ }))
    expect(respond).toHaveBeenCalledExactlyOnceWith(
      `${COLOR.question}\nYou decide\n\n${USES.question}\nLetters\n\n${FILE.question}\nYou decide`
    )
  })

  test('a run that waits is left waiting, never skipped', async () => {
    const user = userEvent.setup()
    ask([COLOR, USES])
    answerLater.current = vi.fn()
    show()
    expect(panel()).toHaveTextContent('The run is waiting for your answer')
    expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Leave all questions/ })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Answer later' }))
    expect(answerLater.current).toHaveBeenCalledOnce()
    expect(respond).not.toHaveBeenCalled()
  })

  test('one question alone has one way past it', async () => {
    const user = userEvent.setup()
    ask([COLOR])
    show()
    expect(screen.queryByRole('button', { name: /^Leave all questions/ })).toBeNull()
    await user.type(screen.getByRole('textbox'), 'half an ans')
    await user.click(screen.getByRole('button', { name: 'Skip' }))
    expect(respond).toHaveBeenCalledExactlyOnceWith(`${COLOR.question}\nYou decide`)
  })

  test('an answer goes to the agent, so nobody can be mentioned in it', async () => {
    const user = userEvent.setup()
    ask([COLOR])
    useChatStore.setState({ currentConversation: { ...useChatStore.getState().currentConversation!, projectId: 'p1' } })
    render(<InputArea isAuthenticated connectionMode="sse" canCollaborate />)
    expect(screen.queryByTestId('composer-addressee')).toBeNull()
    await user.type(screen.getByRole('textbox'), '@')
    expect(screen.getByRole('textbox')).not.toHaveAttribute('aria-expanded')

    act(() => ask([COLOR], { isPromptResponded: true, promptResponse: 'x' }))
    act(() => useChatStore.setState({ currentConversation: { ...useChatStore.getState().currentConversation!, projectId: 'p1' } }))
    expect(screen.getByTestId('composer-mention-offer')).toBeInTheDocument()
  })

  test('an @ typed in an answer does not open the picker on the chat’s draft afterwards', async () => {
    const user = userEvent.setup()
    const inProject = (): void => {
      useChatStore.setState({ currentConversation: { ...useChatStore.getState().currentConversation!, projectId: 'p1' } })
    }
    ask([COLOR])
    inProject()
    render(<InputArea isAuthenticated connectionMode="sse" canCollaborate />)
    await user.type(screen.getByRole('textbox'), '@')
    await user.click(screen.getByRole('button', { name: 'Skip' }))
    act(() => {
      ask([COLOR], { isPromptResponded: true, promptResponse: 'x' })
      inProject()
    })
    expect(screen.getByTestId('composer-mention-offer')).toBeInTheDocument()
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  test('a file is uploaded while the question is open, and the answer waits for it', async () => {
    const user = userEvent.setup()
    ask([FILE])
    const { rerender } = show()
    const letter = new File(['x'], 'Letter.docx')
    await user.upload(panel().querySelector<HTMLInputElement>('input[type=file]')!, letter)
    await waitFor(() => expect(upload.uploadFiles).toHaveBeenCalledWith([letter], { collectionOverride: 's_1' }))

    upload.files = [{ id: 'f1', fileName: 'Letter.docx', status: 'uploading' }]
    rerender(<InputArea isAuthenticated connectionMode="sse" canCollaborate={false} />)
    expect(row(/Letter.docx/)).toHaveAttribute('aria-pressed', 'true')
    await user.click(send())
    expect(screen.getByTestId('composer-held-for-upload')).toBeInTheDocument()
    expect(respond).not.toHaveBeenCalled()

    upload.files = [{ id: 'f1', fileName: 'Letter.docx', status: 'success' }]
    rerender(<InputArea isAuthenticated connectionMode="sse" canCollaborate />)
    expect(respond).toHaveBeenCalledExactlyOnceWith(`${FILE.question}\nLetter.docx`)
  })

  test('words typed before a pick go along with it', async () => {
    const user = userEvent.setup()
    ask([COLOR])
    show()
    await user.type(screen.getByRole('textbox'), 'but darker please')
    await user.click(row(/Navy/))
    expect(respond).toHaveBeenCalledWith('Which colour carries the office?\nNavy, but darker please')
  })

  test('a question without options is answered in the field', async () => {
    const user = userEvent.setup()
    ask([{ question: 'What should the mail say?', options: [] }])
    show()
    expect(within(panel()).queryByRole('group')).toBeNull()
    await user.type(screen.getByPlaceholderText('Your answer …'), 'The plans are ready{Enter}')
    expect(respond).toHaveBeenCalledWith('What should the mail say?\nThe plans are ready')
  })

  test('the answer the agent would choose is marked', () => {
    ask([{ ...COLOR, options: [{ label: 'Navy', recommended: true }, { label: 'Green' }] }])
    show()
    expect(row(/Navy/)).toHaveTextContent('Suggested')
    expect(row(/Green/)).not.toHaveTextContent('Suggested')
  })

  const IBAN = 'AT61 1904 3002 3457 3201'

  test('leaving the questions does not carry an account number past the check', async () => {
    const user = userEvent.setup()
    ask([COLOR, USES])
    show()
    await user.type(screen.getByRole('textbox'), IBAN)
    await user.click(screen.getByRole('button', { name: /^Leave all questions/ }))
    expect(respond).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: /mask/i }))
    expect(respond).toHaveBeenCalledTimes(1)
    expect(respond.mock.calls[0][0]).not.toContain('1904 3002')
  })

  test('nor does an account number typed on an earlier question', async () => {
    const user = userEvent.setup()
    ask([COLOR, { ...COLOR, question: 'And for headings?' }])
    show()
    await user.type(screen.getByRole('textbox'), IBAN)
    await user.click(screen.getByRole('button', { name: 'Next question' }))
    await user.click(row(/Green/))
    expect(respond).not.toHaveBeenCalled()
  })

  const withLetter = async (status: string) => {
    const user = userEvent.setup()
    ask([{ ...FILE, options: [{ label: 'None' }, { label: 'Later' }] }])
    const { rerender } = show()
    await user.upload(panel().querySelector<HTMLInputElement>('input[type=file]')!, new File(['x'], 'Letter.docx'))
    let turn = false
    const becomes = (next: string): void => {
      upload.files = [{ id: 'f', fileName: 'Letter.docx', status: next }]
      turn = !turn
      rerender(<InputArea isAuthenticated connectionMode="sse" canCollaborate={turn} />)
    }
    becomes(status)
    return { user, becomes }
  }
  const held = () => screen.queryByTestId('composer-held-for-upload')

  test.each(['uploading', 'ingesting'])('the reply waits for a file that is still %s, and then goes by itself', async (status) => {
    const { user, becomes } = await withLetter(status)
    await user.type(screen.getByRole('textbox'), 'this one{Enter}')
    expect(respond).not.toHaveBeenCalled()
    becomes('success')
    expect(respond).toHaveBeenCalledExactlyOnceWith(`${FILE.question}\nLetter.docx, this one`)
  })

  test('a waiting reply is dropped as soon as the person changes it', async () => {
    const { user, becomes } = await withLetter('uploading')
    await user.type(screen.getByRole('textbox'), 'this one{Enter}')
    await user.type(screen.getByRole('textbox'), ' or none')
    await waitFor(() => expect(held()).toBeNull())
    becomes('success')
    expect(respond).not.toHaveBeenCalled()
    await user.click(send())
    expect(respond).toHaveBeenCalledExactlyOnceWith(`${FILE.question}\nLetter.docx, this one or none`)
  })

  test('a file that did not arrive is not said to be there', async () => {
    const { user, becomes } = await withLetter('uploading')
    await user.type(screen.getByRole('textbox'), 'this one{Enter}')
    becomes('failed')
    await waitFor(() => expect(held()).toBeNull())
    expect(respond).not.toHaveBeenCalled()
    await user.click(send())
    expect(respond).toHaveBeenCalledExactlyOnceWith(`${FILE.question}\nthis one`)
  })

  test('asking now without the file leaves it out', async () => {
    const { user } = await withLetter('uploading')
    await user.type(screen.getByRole('textbox'), 'this one{Enter}')
    await user.click(within(held()!).getByRole('button'))
    expect(respond).toHaveBeenCalledExactlyOnceWith(`${FILE.question}\nthis one`)
  })

  test('a question that comes while the person writes takes neither the cursor nor the draft', async () => {
    const user = userEvent.setup()
    ask([COLOR])
    useChatStore.setState({ currentConversation: { ...useChatStore.getState().currentConversation!, messages: [] } })
    show()
    const field = screen.getByRole('textbox')
    await user.type(field, 'And then the stairs')
    act(() => ask([COLOR]))
    expect(field).toHaveFocus()
    expect(field).toHaveValue('')
    await user.keyboard('no red ')
    expect(respond).not.toHaveBeenCalled()
    await user.click(row(/Navy/))
    expect(respond).toHaveBeenCalledExactlyOnceWith(`${COLOR.question}\nNavy, no red`)

    act(() => ask([COLOR], { isPromptResponded: true, promptResponse: 'x' }))
    expect(screen.getByRole('textbox')).toHaveValue('And then the stairs')
  })

  test('what was answered so far outlives a reload', async () => {
    const user = userEvent.setup()
    ask([COLOR, USES])
    const { unmount } = show()
    await user.click(row(/Navy/))
    await user.type(screen.getByRole('textbox'), 'site signs')
    unmount()
    show()
    expect(panel()).toHaveTextContent(USES.question)
    expect(screen.getByRole('textbox')).toHaveValue('site signs')
    await user.click(send())
    expect(respond).toHaveBeenCalledExactlyOnceWith(`${COLOR.question}\nNavy\n\n${USES.question}\nsite signs`)
  })

  test('editing after the check leads back to the words it found', async () => {
    const user = userEvent.setup()
    ask([COLOR, { ...COLOR, question: 'And for headings?' }])
    show()
    await user.type(screen.getByRole('textbox'), IBAN)
    await user.click(screen.getByRole('button', { name: 'Next question' }))
    await user.click(row(/Green/))
    await user.click(screen.getByRole('button', { name: /edit/i }))
    expect(panel()).toHaveTextContent(COLOR.question)
    expect(screen.getByRole('textbox')).toHaveValue(IBAN)
    expect(respond).not.toHaveBeenCalled()
  })

  test('text on its way to the chat leaves a half-written answer alone', async () => {
    const user = userEvent.setup()
    ask([COLOR])
    useChatStore.setState({ composerDrafts: { s_1: 'And then the stairs' } })
    const { rerender } = render(<InputArea isAuthenticated connectionMode="sse" />)
    await user.type(screen.getByRole('textbox'), 'half an answer')
    rerender(<InputArea isAuthenticated connectionMode="sse" addressSettled={false} />)
    await user.type(screen.getByRole('textbox'), ' and more')
    rerender(<InputArea isAuthenticated connectionMode="sse" />)
    expect(screen.getByRole('textbox')).toHaveValue('half an answer')
    expect(useChatStore.getState().getComposerDraft('s_1')).toContain('and more')
  })

  test('a text put into the field from elsewhere waits until the question is closed', () => {
    ask([COLOR])
    show()
    act(() => useChatStore.getState().setComposerPrefill('Make it warmer'))
    expect(screen.getByRole('textbox')).toHaveValue('')
    act(() => ask([COLOR], { isPromptResponded: true, promptResponse: 'x' }))
    expect(screen.getByRole('textbox')).toHaveValue('Make it warmer')
  })

  test('a file that was refused earlier does not hold back a reply whose own file arrived', async () => {
    const { user, becomes } = await withLetter('uploading')
    act(() => useQuestionProgress.getState().open.p1 && useQuestionProgress.setState(({ open }) => ({
      open: Object.fromEntries(Object.entries(open).map(([id, kept]) => [id, { ...kept, drafts: kept.drafts.map((draft) => ({ ...draft, files: ['Huge.docx', ...draft.files] })) }])),
    })))
    await user.type(screen.getByRole('textbox'), 'this one{Enter}')
    becomes('success')
    expect(respond).toHaveBeenCalledExactlyOnceWith(`${FILE.question}\nLetter.docx, this one`)
  })

  test('a double click answers one question', async () => {
    const user = userEvent.setup()
    ask([COLOR, { ...COLOR, question: 'And for headings?' }])
    show()
    await user.click(row(/Navy/))
    fireEvent.click(row(/Navy/), { detail: 2 })
    expect(respond).not.toHaveBeenCalled()
  })

  test('the lines of a longer answer stay', async () => {
    const user = userEvent.setup()
    ask([{ question: 'What is on the agenda?', options: [] }])
    show()
    await user.type(screen.getByRole('textbox'), 'Roof{Shift>}{Enter}{Enter}{/Shift}Stairs{Enter}')
    expect(respond).toHaveBeenCalledExactlyOnceWith('What is on the agenda?\nRoof\nStairs')
  })

  test('nobody else’s question is answered here, nor one already answered', () => {
    ask([COLOR], { promptFor: 'someone-else' })
    const { unmount } = show()
    expect(screen.queryByTestId('agent-questions')).not.toBeInTheDocument()
    unmount()
    ask([COLOR], { isPromptResponded: true, promptResponse: 'x' })
    show()
    expect(screen.queryByTestId('agent-questions')).not.toBeInTheDocument()
  })
})

describe('what the thread keeps of them', () => {
  test('nothing while they are open here, the answers afterwards, and for others whom they wait for', () => {
    const { container, rerender } = render(<AskedQuestions questions={[COLOR]} isAddressee />)
    expect(container.querySelector('[data-testid="asked-questions"]')).toBeNull()
    rerender(<AskedQuestions questions={[COLOR]} isAddressee answers={`${COLOR.question}\nGreen`} />)
    expect(screen.getByText('Green')).toBeInTheDocument()
    rerender(<AskedQuestions questions={[COLOR]} isAddressee={false} addresseeName="Anna" />)
    expect(screen.getByText(COLOR.question)).toBeInTheDocument()
    expect(screen.getByText(/Anna/)).toBeInTheDocument()
  })
})
