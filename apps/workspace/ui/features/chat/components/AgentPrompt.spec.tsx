import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import { AgentPrompt } from './AgentPrompt'
import { chatCopy } from '@/i18n/namespaces/chat'
import { useChatStore } from '../store'
import { useLayoutStore } from '@/features/layout/store'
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

  test('keeps non-approval prompt content untouched', () => {
    render(
      <AgentPrompt content="Which building class applies?" />
    )

    expect(screen.getByTestId('markdown')).toHaveTextContent('Which building class applies?')
    expect(screen.queryByText(/several minutes/i)).not.toBeInTheDocument()
  })
})

describe('AgentPrompt — three-way plan decision', () => {
  const THREE_WAY_CONTENT =
    '**Research Plan Preview**\n\n**Title:** Brandschutz in Wien\n\n**Sections:**\n  1. Einleitung\n\n---\n' +
    'Reply **approve** to proceed, **shallow** for a quick answer instead, ' +
    '**cancel** to dismiss, or provide feedback to revise the plan.'

  beforeEach(() => {
    useChatStore.setState({ respondToInteractionFn: null })
  })

  test('renders all three actions and sends the wire keyword for each', async () => {
    const user = userEvent.setup()
    const respond = vi.fn()
    useChatStore.setState({ respondToInteractionFn: respond })

    render(<AgentPrompt content={THREE_WAY_CONTENT} />)

    await user.click(screen.getByRole('button', { name: /cancel the research/i }))
    await user.click(screen.getByRole('button', { name: /answer the question briefly/i }))
    await user.click(screen.getByRole('button', { name: /approve plan/i }))

    expect(respond.mock.calls.map((c) => c[0])).toEqual(['cancel', 'shallow', 'approve'])
  })

  test('strips the whole envelope line and localizes the plan scaffolding', () => {
    useChatStore.setState({ respondToInteractionFn: vi.fn() })

    render(<AgentPrompt content={THREE_WAY_CONTENT} />)

    const markdown = screen.getByTestId('markdown')
    expect(markdown).not.toHaveTextContent(/reply/i)
    expect(markdown).not.toHaveTextContent(/provide feedback/i)
    expect(markdown).not.toHaveTextContent('Research Plan Preview')
    expect(markdown).toHaveTextContent('Research plan')
    expect(markdown).toHaveTextContent('Brandschutz in Wien')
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

  test('withholds the approve/reject buttons too', () => {
    render(
      <AgentPrompt
        content="Do you approve this plan?"
        isAddressee={false}
        addresseeName="Matthias Bigl"
      />
    )

    expect(screen.queryByRole('button', { name: /approve/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /reject/i })).not.toBeInTheDocument()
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

describe('AgentPrompt — the plan card', () => {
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

  beforeEach(() => {
    useChatStore.setState({ respondToInteractionFn: null })
  })

  test('renders the sections, the genre and the depth as controls, and hides the fence', () => {
    useChatStore.setState({ respondToInteractionFn: vi.fn() })
    render(<AgentPrompt content={CONTENT} />)
    expect(screen.getAllByTestId('plan-point').map((li) => li.textContent)).toEqual([
      'Gebäudeklasse',
      'Fluchtwege',
    ])
    expect(screen.getByRole('radio', { name: 'Compliance review' })).toHaveAttribute(
      'aria-checked',
      'true'
    )
    expect(screen.getByRole('radio', { name: 'Short review' })).toHaveAttribute(
      'aria-checked',
      'true'
    )
    expect(screen.queryByText(/plan_json/)).not.toBeInTheDocument()
  })

  test('an untouched plan approves with the bare keyword', async () => {
    const respond = vi.fn()
    useChatStore.setState({ respondToInteractionFn: respond })
    render(<AgentPrompt content={CONTENT} />)
    await userEvent.setup().click(screen.getByRole('button', { name: /approve plan/i }))
    expect(respond).toHaveBeenCalledWith('approve')
  })

  test('a struck point, a new point and a changed depth travel with the approval', async () => {
    const user = userEvent.setup()
    const respond = vi.fn()
    useChatStore.setState({ respondToInteractionFn: respond })
    render(<AgentPrompt content={CONTENT} />)
    await user.click(screen.getByRole('button', { name: 'Remove section: Fluchtwege' }))
    await user.type(
      screen.getByRole('textbox', { name: 'Add a section' }),
      'Landesabweichungen{enter}'
    )
    await user.click(screen.getByRole('radio', { name: 'Full opinion' }))
    await user.click(screen.getByRole('button', { name: /approve plan/i }))
    const reply = respond.mock.calls[0]?.[0] as string
    expect(reply.startsWith('approve {')).toBe(true)
    expect(JSON.parse(reply.slice('approve '.length))).toEqual({
      sections: ['Gebäudeklasse', 'Landesabweichungen'],
      genre: 'inspection_report',
      depth: 'expert_report',
      basis: [],
      excluded: [],
    })
  })

  test('the composer’s sources travel with the approval as the Rahmen', async () => {
    const respond = vi.fn()
    useChatStore.setState({ respondToInteractionFn: respond })
    useLayoutStore.setState({
      enabledDataSourceIds: ['knowledge_base'],
      availableDataSources: [
        { id: 'knowledge_base', name: 'Wissensbasis' },
        { id: 'web_search', name: 'Web' },
      ],
    })
    try {
      render(<AgentPrompt content={CONTENT} />)
      expect(screen.getByTestId('plan-frame')).toHaveTextContent('Wissensbasis')
      expect(screen.getByTestId('plan-frame')).not.toHaveTextContent('Web')
      await userEvent.setup().click(screen.getByRole('button', { name: /approve plan/i }))
      const reply = respond.mock.calls[0]?.[0] as string
      expect(JSON.parse(reply.slice('approve '.length))).toMatchObject({
        data_sources: ['knowledge_base'],
      })
    } finally {
      useLayoutStore.setState({ enabledDataSourceIds: [], availableDataSources: null })
    }
  })

  test('the documents the reader names travel with the approval', async () => {
    const user = userEvent.setup()
    const respond = vi.fn()
    useChatStore.setState({ respondToInteractionFn: respond })
    const content = CONTENT.replace(
      '"depth":"quick_check"',
      '"depth":"quick_check","basis":[],"excluded":[],"documents":[{"name":"Einreichplan.pdf","title":"Einreichplan EG","shelf":"project"},{"name":"alt.pdf","shelf":"office_shelf"}]'
    )
    render(<AgentPrompt content={content} />)
    await user.click(screen.getByTestId('plan-documents-pick'))
    await user.click(screen.getByRole('button', { name: 'Read in full: Einreichplan EG' }))
    await user.click(screen.getByRole('button', { name: 'Exclude: alt.pdf' }))
    await user.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.getByTestId('plan-basis')).toHaveTextContent('Einreichplan EG')
    expect(screen.getByTestId('plan-excluded')).toHaveTextContent('alt.pdf')
    await user.click(screen.getByRole('button', { name: /approve plan/i }))
    const reply = respond.mock.calls[0]?.[0] as string
    expect(JSON.parse(reply.slice('approve '.length))).toMatchObject({
      basis: ['Einreichplan.pdf'],
      excluded: ['alt.pdf'],
    })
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
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  test('a bare approval counts the plan it was shown', () => {
    render(<AgentPrompt content={CONTENT} isResponded response="approve" />)
    expect(screen.getByTestId('plan-record')).toHaveTextContent('Plan approved · 2 sections')
  })

  test('a shallow answer to a plan says so, not that the plan was approved', () => {
    render(<AgentPrompt content={CONTENT} isResponded response="shallow" />)
    expect(screen.getByTestId('plan-record')).toHaveTextContent(chatCopy.messages.en.agentPrompt.responseShallow)
  })

  test('the leaving decision is out of reach while it fades', async () => {
    useChatStore.setState({ respondToInteractionFn: vi.fn() })
    const { rerender } = render(<AgentPrompt content={CONTENT} />)
    rerender(<AgentPrompt content={CONTENT} isResponded response="approve" />)

    const leaving = await screen.findByRole('button', { name: /approve plan/i, hidden: true })
    const slot = leaving.closest('[inert]')
    expect(slot).not.toBeNull()
    expect(slot).toHaveAttribute('aria-hidden', 'true')
    expect(slot).toHaveClass('pointer-events-none')
    expect(await screen.findByTestId('plan-record')).toBeInTheDocument()
  })
})
