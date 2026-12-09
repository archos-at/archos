import { render, screen } from '@/test-utils'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import { AgentResponse } from '../AgentResponse'
import { asStoreState, type DeepPartial, type StoreSelector } from '@/test-utils/store-fixtures'
import type { ChatStoreWithHydration } from '../../store'
import { resetDecidedProposals } from '@/features/cards/decided-proposals'

const storeFixture = vi.hoisted(() => ({ projectId: null as string | null }))

vi.mock('../../store', () => ({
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

  describe('lede typesetting', () => {
    const longAnswer = [
      'Für GK 4 gilt REI 90 für tragende Bauteile.',
      'A'.repeat(320),
      'B'.repeat(320),
    ].join('\n\n')

    test('a summary shown while the answer streams is not taken back when the prose repeats it', () => {
      const summary = 'Für GK 4 gilt REI 90 für tragende Bauteile.'
      const meta = { v: 1 as const, summary, verdict: { value: 'REI 90', subject: 'Feuerwiderstand' } }
      const { rerender } = render(<AgentResponse content="" answerMeta={meta} isStreaming />)
      expect(screen.getByText(summary)).toBeInTheDocument()

      rerender(<AgentResponse content={longAnswer} answerMeta={meta} isStreaming />)
      rerender(<AgentResponse content={longAnswer} answerMeta={meta} />)
      expect(screen.getAllByText(summary).length).toBeGreaterThanOrEqual(1)
      expect(document.querySelector('header')?.textContent).toContain(summary)
    })
  })
})
