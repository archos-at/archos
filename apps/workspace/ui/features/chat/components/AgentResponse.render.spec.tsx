import { render, screen } from '@/test-utils'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import { AgentResponse } from './AgentResponse'
import type { AnswerCard } from '@/shared/cards/schemas'
import { calculationCard } from './AgentResponse.fixtures'
import { resetDecidedProposals } from '@/features/cards/decided-proposals'

vi.mock('../store', () => import('@/test-utils/signed-out-chat'))

vi.mock('@/adapters/auth', () => import('@/test-utils/signed-out-chat'))

vi.mock('@/shared/components/MarkdownRenderer', () => ({
  MarkdownRenderer: ({ content }: { content: string }) => <span>{content}</span>,
}))

describe('AgentResponse', () => {
  beforeEach(() => {
    vi.clearAllMocks()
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

  test('a criterion the result misses stands in a note above the answer, and an ordinary answer has none', () => {
    const note = 'Ein Kriterium ist nicht erfüllt: Plan A-202 fehlt.'
    const { rerender } = render(<AgentResponse content={`${note}\n\nDrei Änderungen.`} />)
    expect(screen.getByTestId('answer-unmet-criterion')).toHaveTextContent(note)
    expect(screen.getByTestId('answer-unmet-criterion')).not.toHaveTextContent('Drei Änderungen.')
    expect(screen.getByText('Drei Änderungen.')).toBeInTheDocument()
    rerender(<AgentResponse content="Drei Änderungen." />)
    expect(screen.queryByTestId('answer-unmet-criterion')).toBeNull()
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

})
