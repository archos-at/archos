import { render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { RetryThoroughButton } from './RetryThoroughButton'
import { useEffortStore } from '../stores/effort-store'

const send = vi.fn()
const capture = vi.fn()

vi.mock('@/lib/analytics/posthog', () => ({ capturePosthog: (...args: unknown[]) => capture(...args) }))
let busy = false
vi.mock('../hooks/use-current-session-busy', () => ({ useIsCurrentSessionBusy: () => busy }))
let answerRanAt: string | undefined
let askedAbout: { messageId: string; text: string } | undefined
vi.mock('../store', () => ({
  useChatStore: vi.fn((selector: (s: unknown) => unknown) =>
    selector({
      projectId: 'proj_1',
      chatSendFn: send,
      currentConversation: {
        id: 'conv_1',
        messages: [
          {
            id: 'u1',
            role: 'user',
            messageType: 'user',
            content: 'Wie breit muss die Treppe sein?',
            answerExcerpt: askedAbout,
          },
          {
            id: 'a1',
            role: 'assistant',
            messageType: 'assistant',
            content: 'Mindestens 1,20 m.',
            reasoningEffort: answerRanAt,
          },
        ],
      },
    }),
  ),
}))

const retryName = /same question again/i

beforeEach(() => {
  send.mockReset()
  capture.mockReset()
  useEffortStore.setState({ orgDefault: 'medium', draft: null, byConversation: {} })
  answerRanAt = undefined
  askedAbout = undefined
  busy = false
})

describe('RetryThoroughButton', () => {
  test('stands only while the answer is voted down', async () => {
    const { rerender } = render(<RetryThoroughButton messageId="a1" conversationId="conv_1" downVoted={false} />)
    expect(screen.queryByRole('button', { name: retryName })).toBeNull()

    rerender(<RetryThoroughButton messageId="a1" conversationId="conv_1" downVoted />)
    expect(screen.getByRole('button', { name: retryName })).toBeInTheDocument()

    rerender(<RetryThoroughButton messageId="a1" conversationId="conv_1" downVoted={false} />)
    await waitFor(() => expect(screen.queryByRole('button', { name: retryName })).toBeNull())
  })

  test('re-asks the original question at high without touching the effort store', async () => {
    render(<RetryThoroughButton messageId="a1" conversationId="conv_1" downVoted />)
    await userEvent.click(screen.getByRole('button', { name: retryName }))

    expect(send).toHaveBeenCalledWith('Wie breit muss die Treppe sein?', { reasoningEffort: 'high' })
    expect(useEffortStore.getState().byConversation).toEqual({})
    expect(useEffortStore.getState().draft).toBeNull()
    expect(capture).toHaveBeenCalledWith('answer_retry_thorough', {
      message_id: 'a1',
      original_effort: 'medium',
    })
  })

  test('keeps the focus while the new answer is written, and asks no second time', async () => {
    const { rerender } = render(<RetryThoroughButton messageId="a1" conversationId="conv_1" downVoted />)
    const again = screen.getByRole('button', { name: retryName })
    await userEvent.click(again)
    busy = true
    rerender(<RetryThoroughButton messageId="a1" conversationId="conv_1" downVoted />)
    await userEvent.keyboard('{Enter}')

    expect(again).toHaveFocus()
    expect(again).toHaveAttribute('aria-disabled', 'true')
    expect(send).toHaveBeenCalledTimes(1)
  })

  test('re-asks about the part of the answer the question was asked about', async () => {
    askedAbout = { messageId: 'a0', text: 'Die Laufbreite beträgt mindestens 1,20 m.' }
    render(<RetryThoroughButton messageId="a1" conversationId="conv_1" downVoted />)
    await userEvent.click(screen.getByRole('button', { name: retryName }))

    expect(send).toHaveBeenCalledWith('Wie breit muss die Treppe sein?', {
      reasoningEffort: 'high',
      answerExcerpt: askedAbout,
    })
  })

  test('steps high up to xhigh and hides at xhigh', async () => {
    useEffortStore.setState({ byConversation: { conv_1: 'high' } })
    const { unmount } = render(<RetryThoroughButton messageId="a1" conversationId="conv_1" downVoted />)
    await userEvent.click(screen.getByRole('button', { name: retryName }))
    expect(send).toHaveBeenCalledWith(expect.any(String), { reasoningEffort: 'xhigh' })
    unmount()

    useEffortStore.setState({ byConversation: { conv_1: 'xhigh' } })
    render(<RetryThoroughButton messageId="a1" conversationId="conv_1" downVoted />)
    expect(screen.queryByRole('button', { name: retryName })).toBeNull()
  })

  test('steps up from the level the answer ran at, not from where the dial moved since', async () => {
    answerRanAt = 'medium'
    useEffortStore.setState({ byConversation: { conv_1: 'high' } })
    const { unmount } = render(<RetryThoroughButton messageId="a1" conversationId="conv_1" downVoted />)
    await userEvent.click(screen.getByRole('button', { name: retryName }))
    expect(send).toHaveBeenCalledWith(expect.any(String), { reasoningEffort: 'high' })
    expect(capture).toHaveBeenCalledWith('answer_retry_thorough', { message_id: 'a1', original_effort: 'medium' })
    unmount()

    answerRanAt = 'xhigh'
    useEffortStore.setState({ byConversation: { conv_1: 'minimal' } })
    render(<RetryThoroughButton messageId="a1" conversationId="conv_1" downVoted />)
    expect(screen.queryByRole('button', { name: retryName })).toBeNull()
  })

  test('falls back to the dial for an answer with no recorded level', async () => {
    useEffortStore.setState({ byConversation: { conv_1: 'high' } })
    render(<RetryThoroughButton messageId="a1" conversationId="conv_1" downVoted />)
    await userEvent.click(screen.getByRole('button', { name: retryName }))
    expect(send).toHaveBeenCalledWith(expect.any(String), { reasoningEffort: 'xhigh' })
  })
})
