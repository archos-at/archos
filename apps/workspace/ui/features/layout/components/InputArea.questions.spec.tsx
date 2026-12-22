import { render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { StoredQuestion } from '@/lib/conversations/message-prompt'
import { useChatStore } from '@/features/chat/store'
import { AskedQuestions } from '@/features/chat'
import type { ChatMessage } from '@/features/chat/types'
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
  respond.mockReset()
  sendMessage.mockReset()
  upload.uploadFiles.mockReset()
  upload.files = []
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
    expect(send()).toBeDisabled()

    upload.files = [{ id: 'f1', fileName: 'Letter.docx', status: 'success' }]
    rerender(<InputArea isAuthenticated connectionMode="sse" canCollaborate />)
    await user.click(send())
    expect(respond).toHaveBeenCalledExactlyOnceWith(`${FILE.question}\nLetter.docx`)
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
