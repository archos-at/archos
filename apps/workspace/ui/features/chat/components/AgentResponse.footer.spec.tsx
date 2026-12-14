import { render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import { AgentResponse } from './AgentResponse'
import { asStoreState, type DeepPartial, type StoreSelector } from '@/test-utils/store-fixtures'
import type { ChatStoreWithHydration } from '../store'
import { resetDecidedProposals } from '@/features/cards/decided-proposals'

const storeFixture = vi.hoisted(() => ({ projectId: null as string | null }))

vi.mock('../store', () => ({
  useChatStore: vi.fn((selector?: StoreSelector<ChatStoreWithHydration>) => {
    const state: DeepPartial<ChatStoreWithHydration> = {
      currentConversation: null,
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
    resetDecidedProposals()
  })

  describe('merged provenance footer (default card)', () => {

    test('renders no meta row at all while the answer is still streaming', () => {
      const { container } = render(<AgentResponse content="Answer" isStreaming />)

      expect(container.querySelector('[class*="animation-delay"]')).toBeNull()
      expect(screen.queryByRole('button', { name: 'Copy answer' })).not.toBeInTheDocument()
    })

    test('the foot takes the answer’s own white under one hairline, never a grey band', () => {
      render(<AgentResponse content="Answer" />)

      const footer = screen.getByTestId('answer-footer')
      const shell = footer.closest('article')?.firstElementChild
      expect(footer.className).toContain('border-t')
      expect(footer.className).not.toMatch(/\bbg-/)
      expect(shell?.className).toContain('bg-card')
      expect(shell?.className).not.toMatch(/bg-input-background|bg-muted/)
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
