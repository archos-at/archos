import { render, screen } from '@/test-utils'
import { vi, describe, test, expect, beforeAll, beforeEach } from 'vitest'
import { AgentResponse } from './AgentResponse'
import { asStoreState, type DeepPartial, type StoreSelector } from '@/test-utils/store-fixtures'
import type { ChatStoreWithHydration } from '../store'
import type { AnswerCard } from '@/shared/cards/schemas'
import { calculationCard } from './AgentResponse.fixtures'
import { resetDecidedProposals } from '@/features/cards/decided-proposals'
import { rendererSettled } from '@/features/a2ui/A2uiCard'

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

vi.mock('../hooks/use-answer-file-references', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../hooks/use-answer-file-references')>()
  return { ...actual, useAnswerFileReferences: vi.fn(actual.useAnswerFileReferences) }
})

vi.mock('@/shared/components/MarkdownRenderer', () => ({
  MarkdownRenderer: ({ content }: { content: string }) => <span>{content}</span>,
}))

beforeAll(rendererSettled)

describe('AgentResponse', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    storeFixture.projectId = null
    resetDecidedProposals()
  })

  describe('a read-only answer (somebody else\'s turn)', () => {
    const proposal = {
      type: 'memory_proposal',
      title: 'Merken?',
      content: 'Fluchtweg über den Innenhof',
      kind: 'decision',
      confidence: 'medium',
    } as unknown as AnswerCard

    test('offers no feedback even when it is handed a message id', () => {
      render(<AgentResponse content="Answer" messageId="m1" readOnly />)
      expect(
        screen.queryByRole('button', { name: 'Mark this answer as helpful' })
      ).not.toBeInTheDocument()
    })

    test('draws no card that can decide, even when it is handed a message id', () => {
      render(<AgentResponse content="Answer" messageId="m1" cards={[proposal]} readOnly />)
      expect(screen.getByText('Fluchtweg über den Innenhof')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Yes, remember org-wide' })).not.toBeInTheDocument()
    })
  })

  test('a cut-off marks the details trigger instead of opening it under the reader', () => {
    render(<AgentResponse content="Response" timestamp="2024-01-15T14:30:00Z" researchTruncated />)
    const trigger = screen.getByTestId('answer-details-trigger')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByTestId('answer-details-attention')).toBeInTheDocument()
    expect(trigger).toHaveAccessibleName(/notes|Hinweisen/)
  })

  test('an answer without a warning carries no mark on its trigger', () => {
    render(<AgentResponse content="Response" timestamp="2024-01-15T14:30:00Z" />)
    expect(screen.queryByTestId('answer-details-attention')).toBeNull()
  })

  test('renders unplaced cards after the answer body, not before it', () => {
    const cards = [
      calculationCard('Nachgestellte Karte'),
    ]

    const { container } = render(<AgentResponse content="Die Antwort." cards={cards} />)

    const body = container.textContent ?? ''
    expect(body.indexOf('Die Antwort.')).toBeGreaterThanOrEqual(0)
    expect(body.indexOf('Nachgestellte Karte')).toBeGreaterThan(body.indexOf('Die Antwort.'))
  })

  test('leaves a card the answer placed inline out of the block', () => {
    const cards = [
      calculationCard('Platzierte Karte'),
    ]

    render(<AgentResponse content={'Die Antwort.\n\n[[card:1]]'} cards={cards} />)

    expect(screen.queryByText('Platzierte Karte')).not.toBeInTheDocument()
  })
})
