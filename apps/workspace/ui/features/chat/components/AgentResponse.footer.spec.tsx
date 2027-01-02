import { render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import { AgentResponse } from './AgentResponse'
import { asStoreState, type DeepPartial, type StoreSelector } from '@/test-utils/store-fixtures'
import type { ChatStoreWithHydration } from '../store'
import { __clearAnswerFeedbackCache } from '../hooks/use-answer-feedback'
import { resetDecidedProposals } from '@/features/cards/decided-proposals'

const storeFixture = vi.hoisted(() => ({
  projectId: null as string | null,
  currentConversation: null as null | { id: string; messages: { id: string; role: 'user' | 'assistant'; content: string }[] },
  chatSendFn: null as null | (() => void),
}))

vi.mock('../store', () => ({
  useChatStore: vi.fn((selector?: StoreSelector<ChatStoreWithHydration>) => {
    const state: DeepPartial<ChatStoreWithHydration> = {
      currentConversation: storeFixture.currentConversation,
      chatSendFn: storeFixture.chatSendFn,
      projectId: storeFixture.projectId,
      patchConversationMessage: vi.fn(),
    }
    return selector ? selector(asStoreState<ChatStoreWithHydration>(state)) : state
  }),
}))

vi.mock('@/adapters/auth', () => ({
  useAuth: () => ({
    accessToken: null,
  }),
}))

vi.mock('@/shared/components/MarkdownRenderer', () => ({
  MarkdownRenderer: ({ content }: { content: string }) => <span>{content}</span>,
}))

describe('AgentResponse', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    storeFixture.projectId = null
    storeFixture.currentConversation = null
    storeFixture.chatSendFn = null
    __clearAnswerFeedbackCache()
    resetDecidedProposals()
  })

  describe('merged provenance footer (default card)', () => {

    test('the thumbs and the panel they open share the box the thread keeps in view', () => {
      render(<AgentResponse content="Answer" messageId="m1" />)

      expect(screen.getByTestId('answer-footer')).toHaveAttribute('data-opens-in-view')
    })

    test('renders no meta row at all while the answer is still streaming', () => {
      const { container } = render(<AgentResponse content="Answer" isStreaming />)

      expect(container.querySelector('[class*="animation-delay"]')).toBeNull()
      expect(screen.queryByRole('button', { name: 'Copy answer' })).not.toBeInTheDocument()
    })

    test('beside a plan the actions wrap inside the chat column instead of running under the plan, the vote keeps its divider and every press keeps 44px on touch', () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ feedback: [] }) })
      )
      try {
        render(
          <AgentResponse
            content="Answer"
            messageId="m-narrow"
            conversationId="conv-1"
            answerConfidence="high"
            timestamp={new Date('2026-07-17T10:30:00')}
          />
        )
        const row = screen.getByTestId('answer-footer-actions')
        expect(row).toHaveClass('flex-wrap', 'max-w-full')
        expect(within(row).getByTestId('answer-actions')).toHaveClass('flex-wrap')

        const vote = within(row).getByTestId('answer-footer-vote')
        expect(vote).toHaveClass('flex-wrap')
        expect(vote.firstElementChild).toHaveAttribute('aria-hidden', 'true')
        expect(within(vote).getByRole('button', { name: 'Mark this answer as not helpful' })).toBeInTheDocument()

        const presses = within(row).getAllByRole('button')
        expect(presses.length).toBeGreaterThanOrEqual(4)
        for (const press of presses) expect(press.className).toMatch(/pointer-coarse:(?:size|h)-11/)
      } finally {
        vi.unstubAllGlobals()
      }
    })

    test('the down-vote leaves every control of the row in its place: the offer to answer again stands below the row, with the reasons and after they are closed', async () => {
      const user = userEvent.setup()
      storeFixture.chatSendFn = vi.fn()
      storeFixture.currentConversation = {
        id: 'conv-1',
        messages: [
          { id: 'q-1', role: 'user', content: 'How wide must the stair be?' },
          { id: 'm-vote', role: 'assistant', content: 'Answer' },
        ],
      }
      const votes: { messageId: string; verdict: string }[] = []
      vi.stubGlobal(
        'fetch',
        vi.fn(async (_url: string, init?: RequestInit) => {
          if (init?.method === 'POST') votes.push(JSON.parse(String(init.body)))
          if (init?.method === 'DELETE') votes.length = 0
          return { ok: true, status: 200, json: async () => ({ feedback: votes.slice(-1) }) }
        })
      )
      const answer = <AgentResponse content="Answer" messageId="m-vote" conversationId="conv-1" timestamp={new Date('2026-07-17T10:30:00')} />
      const offer = () => screen.queryByRole('button', { name: /same question again/i })
      const row = () => screen.getByTestId('answer-footer-actions')
      const down = () => within(row()).getByRole('button', { name: 'Mark this answer as not helpful' })
      try {
        const { unmount } = render(answer)
        const before = within(row()).getAllByRole('button')
        expect(offer()).toBeNull()

        await user.click(down())
        await waitFor(() => expect(screen.getByTestId('answer-footer-drawer')).toHaveAttribute('data-panel', 'reasons'))
        expect(within(row()).getAllByRole('button')).toEqual(before)
        expect(offer()).not.toBeNull()
        expect(down().compareDocumentPosition(offer()!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)

        await user.keyboard('{Escape}')
        await waitFor(() => expect(screen.getByTestId('answer-footer-drawer')).not.toHaveAttribute('data-panel'))
        expect(offer()).not.toBeNull()
        await waitFor(() => expect(votes).toHaveLength(1))
        unmount()

        __clearAnswerFeedbackCache()
        render(answer)
        await waitFor(() => expect(offer()).not.toBeNull())
        expect(screen.getByTestId('answer-footer-drawer')).not.toHaveAttribute('data-panel')
        expect(within(row()).getAllByRole('button')).toHaveLength(before.length)

        await user.click(down())
        await waitFor(() => expect(offer()).toBeNull())
      } finally {
        vi.unstubAllGlobals()
      }
    })

    test('the drawer holds one thing at a time: the down-vote swaps out the open details', async () => {
      const user = userEvent.setup()
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ feedback: [] }) })
      )
      try {
        render(
          <AgentResponse
            content="Answer"
            messageId="m-swap"
            conversationId="conv-1"
            answerConfidence="high"
            timestamp={new Date('2026-07-17T10:30:00')}
          />
        )
        const trigger = screen.getByTestId('answer-details-trigger')
        expect(within(screen.getByTestId('answer-footer-actions')).getAllByRole('button')[0]).toBe(trigger)
        const drawer = screen.getByTestId('answer-footer-drawer')

        await user.click(trigger)
        expect(trigger).toHaveAttribute('aria-expanded', 'true')
        await waitFor(() => expect(drawer).toHaveAttribute('data-panel', 'details'))

        const down = screen.getByRole('button', { name: 'Mark this answer as not helpful' })
        await user.click(down)
        expect(trigger).toHaveAttribute('aria-expanded', 'false')
        await waitFor(() => expect(drawer).toHaveAttribute('data-panel', 'reasons'))
        expect(within(drawer).queryByText('Confidence: high')).not.toBeInTheDocument()
      } finally {
        vi.unstubAllGlobals()
      }
    })
  })
})
