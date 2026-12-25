import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import { AgentPrompt } from './AgentPrompt'
import { chatCopy } from '@/i18n/namespaces/chat'
import { useChatStore } from '../store'
import { PRODUCT_NAME } from '@/lib/brand'

vi.mock('@/shared/components/MarkdownRenderer', () => ({
  MarkdownRenderer: ({ content }: { content: string }) => (
    <div data-testid="markdown">{content}</div>
  ),
}))

const opts = (...labels: string[]) => labels.map((label, i) => ({ id: `o${i + 1}`, label }))

describe('AgentPrompt', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useChatStore.setState({ respondToInteractionFn: null })
  })

  test('the pick keeps keyboard focus when the cards lock, and a locked card sends nothing', async () => {
    const user = userEvent.setup()
    const respond = vi.fn()
    useChatStore.setState({ respondToInteractionFn: respond })
    const options = opts('Option A', 'Option B')
    const { rerender } = render(<AgentPrompt content="Choose one:" options={options} />)
    const pick = screen.getByRole('button', { name: /option a/i })
    pick.focus()
    await user.keyboard('{Enter}')
    expect(respond).toHaveBeenCalledWith('o1')
    rerender(<AgentPrompt content="Choose one:" options={options} isResponded response="o1" />)
    expect(screen.getByRole('button', { name: /option a/i })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: /option b/i }))
    expect(respond).toHaveBeenCalledTimes(1)
  })

  test('digit key selects the matching option', async () => {
    const user = userEvent.setup()
    const respond = vi.fn()
    useChatStore.setState({ respondToInteractionFn: respond })

    render(
      <AgentPrompt
        content="Choose one:"
        options={opts('Option A', 'Option B', 'Option C')}
      />
    )

    await user.keyboard('2')
    expect(respond).toHaveBeenCalledTimes(1)
    expect(respond).toHaveBeenCalledWith('o2')
  })

  test('digit beyond the option count is ignored', async () => {
    const user = userEvent.setup()
    const respond = vi.fn()
    useChatStore.setState({ respondToInteractionFn: respond })

    render(<AgentPrompt content="Choose one:" options={opts('Only A')} />)

    await user.keyboard('5')
    expect(respond).not.toHaveBeenCalled()
  })

  test('digit typed inside a text field does not select an option', async () => {
    const user = userEvent.setup()
    const respond = vi.fn()
    useChatStore.setState({ respondToInteractionFn: respond })

    render(
      <>
        <input aria-label="composer" />
        <AgentPrompt
          content="Choose one:"
          options={opts('Option A', 'Option B')}
        />
      </>
    )

    await user.click(screen.getByLabelText('composer'))
    await user.keyboard('1')

    expect(respond).not.toHaveBeenCalled()
    expect(screen.getByLabelText('composer')).toHaveValue('1')
  })

  test('options render read-only (disabled) when no response callback is registered', () => {
    render(<AgentPrompt content="Choose one:" options={opts('Option A')} />)

    expect(screen.getByText('Option A')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /option a/i })).toHaveAttribute('aria-disabled', 'true')
  })
})

describe('AgentPrompt — a question addressed to somebody else', () => {
  beforeEach(() => {
    useChatStore.setState({ respondToInteractionFn: vi.fn() })
  })

  test('says who is being waited for instead of offering the choice', async () => {
    const user = userEvent.setup()
    const respond = vi.fn()
    useChatStore.setState({ respondToInteractionFn: respond })

    render(
      <AgentPrompt
        content="Welcher Kern?"
        options={opts('Nur Kern B', 'Beide Kerne')}
        isAddressee={false}
        addresseeName="Matthias Bigl"
      />
    )

    expect(screen.getByTestId('agent-prompt-awaiting-other')).toHaveTextContent(
      `${PRODUCT_NAME} is waiting for Matthias Bigl`
    )

    await user.click(screen.getByText('Beide Kerne'))
    expect(respond).not.toHaveBeenCalled()
  })

  test('an ANSWERED prompt needs no waiting line — it shows the decision', () => {
    render(
      <AgentPrompt
        content="Welcher Kern?"
        options={opts('Nur Kern B', 'Beide Kerne')}
        isResponded
        response="o2"
        isAddressee={false}
        addresseeName="Matthias Bigl"
      />
    )

    expect(screen.queryByTestId('agent-prompt-awaiting-other')).not.toBeInTheDocument()
  })
})

describe('AgentPrompt — the record of a research plan', () => {
  const PLAN = {
    title: 'Brandschutz in Wien',
    sections: ['Gebäudeklasse', 'Fluchtwege'],
    genre: 'inspection_report',
    depth: 'quick_check',
  }
  const CONTENT =
    '**Research Plan Preview**\n\n**Title:** Brandschutz in Wien\n\n**Sections:**\n  1. Gebäudeklasse\n  2. Fluchtwege\n\n' +
    '```plan_json\n' +
    JSON.stringify(PLAN) +
    '\n```\n\n---\n' +
    'Reply **approve** to proceed, **shallow** for a quick answer instead, ' +
    '**cancel** to dismiss, or provide feedback to revise the plan.'

  test('a plan nobody decided reads as text, with nothing to press', () => {
    useChatStore.setState({ respondToInteractionFn: vi.fn() })
    render(<AgentPrompt content={CONTENT} />)
    expect(screen.getAllByTestId('plan-point').map((li) => li.textContent)).toEqual([
      'Gebäudeklasse',
      'Fluchtwege',
    ])
    expect(screen.getByTestId('plan-genre')).toHaveTextContent('Compliance review')
    expect(screen.getByTestId('plan-depth')).toHaveTextContent('Short review')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
    const markdown = screen.getByTestId('markdown')
    expect(markdown).toHaveTextContent('Research plan')
    expect(markdown).toHaveTextContent('Brandschutz in Wien')
    expect(markdown).not.toHaveTextContent(/reply|plan_json/i)
  })

  test('the record shows the documents the approval named', async () => {
    const user = userEvent.setup()
    const content = CONTENT.replace(
      '"depth":"quick_check"',
      '"depth":"quick_check","documents":[{"name":"Einreichplan.pdf","title":"Einreichplan EG"}]'
    )
    render(
      <AgentPrompt content={content} isResponded response='approve {"basis":["Einreichplan.pdf"],"excluded":["alt.pdf"]}' />
    )
    await user.click(screen.getByTestId('plan-record-toggle'))
    expect(screen.getByTestId('plan-basis')).toHaveTextContent('Einreichplan EG')
    expect(screen.getByTestId('plan-excluded')).toHaveTextContent('alt.pdf')
  })

  test('an edited approval folds to one line naming the approved plan', () => {
    render(
      <AgentPrompt
        content={CONTENT}
        isResponded
        response='approve {"sections":["Gebäudeklasse","Fluchtwege","Brandabschnitte"],"depth":"expert_report"}'
      />
    )
    expect(screen.getByTestId('plan-record')).toHaveTextContent('Plan approved · 3 sections')
    expect(screen.queryByTestId('plan-checklist')).not.toBeInTheDocument()
  })

  test('the approved plan opens behind the record, read-only and as approved', async () => {
    const user = userEvent.setup()
    render(<AgentPrompt content={CONTENT} isResponded response='approve {"sections":["Nur Fluchtwege"]}' />)
    await user.click(screen.getByTestId('plan-record-toggle'))
    const points = screen.getAllByTestId('plan-point').map((row) => row.textContent)
    expect(points).toEqual(['Nur Fluchtwege'])
    expect(screen.getByTestId('plan-genre')).toBeInTheDocument()
  })

  test('a bare approval counts the plan it was shown', () => {
    render(<AgentPrompt content={CONTENT} isResponded response="approve" />)
    expect(screen.getByTestId('plan-record')).toHaveTextContent('Plan approved · 2 sections')
  })

  test('a shallow answer to a plan says so, not that the plan was approved', () => {
    render(<AgentPrompt content={CONTENT} isResponded response="shallow" />)
    expect(screen.getByTestId('plan-record')).toHaveTextContent(chatCopy.messages.en.agentPrompt.responseShallow)
  })

  test('the leaving line is out of reach while it fades', async () => {
    useChatStore.setState({ respondToInteractionFn: vi.fn() })
    const options = opts('Nur Kern B')
    const { rerender } = render(<AgentPrompt content="Welcher Kern?" options={options} isAddressee={false} />)
    rerender(
      <AgentPrompt content="Welcher Kern?" options={options} isAddressee={false} isResponded response="o1" />
    )

    const slot = screen.getByTestId('agent-prompt-awaiting-other').closest('[inert]')
    expect(slot).not.toBeNull()
    expect(slot).toHaveAttribute('aria-hidden', 'true')
    expect(slot).toHaveClass('pointer-events-none')
  })
})
