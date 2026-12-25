import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'
import { chatCopy } from '@/i18n/namespaces/chat'
import type { Findings } from '@/lib/conversations/message-findings'
import { buildCitationModel } from '../lib/citations'
import { AnswerCitations } from './AnswerCitations'
import { FindingsMatrix } from './FindingsMatrix'

const findings: Findings = {
  v: 1,
  items: [
    {
      requirement: 'Feuerwiderstand tragender Bauteile',
      value: 'REI 60',
      status: 'met',
      grounding: 'sourced',
      reference: { document: 'OIB-Richtlinie 2', section: 'Tabelle 1b', page: 12 },
      citations: [1],
      comment: 'Gilt für GK 4; im Kellergeschoß REI 90.',
    },
    { requirement: 'Zweiter Fluchtweg', status: 'open', grounding: 'open', citations: [] },
  ],
}

describe('FindingsMatrix', () => {
  test('one row per finding, the status in words and the count line in numbers', () => {
    render(<FindingsMatrix findings={findings} />)
    expect(screen.getAllByTestId('finding-row')).toHaveLength(2)
    expect(screen.getByText(chatCopy.messages.en.findings.status.met)).toBeInTheDocument()
    expect(screen.getByText(chatCopy.messages.en.findings.status.open)).toBeInTheDocument()
    expect(
      screen.getByText(`1 ${chatCopy.messages.en.findings.status.met} · 1 ${chatCopy.messages.en.findings.status.open}`)
    ).toBeInTheDocument()
    expect(screen.getByText('REI 60')).toBeInTheDocument()
  })

  test('a reference to a text file names its section and no page', () => {
    const items = [{ requirement: 'Frist', grounding: 'sourced' as const, reference: { document: 'Baubesprechung.md', section: 'Fristen', page: 2 }, citations: [1] }]
    render(<FindingsMatrix findings={{ v: 1, items }} />)
    expect(screen.getByText('Baubesprechung.md · Fristen')).toBeInTheDocument()
  })

  test('a table of rows without verdicts is headed Results, with no status column', () => {
    const results: Findings = {
      v: 1,
      items: [
        { requirement: 'Variante A', value: '12 m', grounding: 'sourced', citations: [1] },
        { requirement: 'Variante B', value: '15 m', grounding: 'sourced', citations: [2] },
      ],
    }
    render(<FindingsMatrix findings={results} />)
    expect(screen.getByTestId('findings-matrix')).toHaveAttribute('data-judged', 'false')
    expect(screen.getByText(chatCopy.messages.en.findings.labelResults)).toBeInTheDocument()
    expect(screen.queryByText(chatCopy.messages.en.findings.columns.status)).not.toBeInTheDocument()
    expect(screen.getByText(chatCopy.messages.en.findings.columns.note)).toBeInTheDocument()
    expect(screen.queryByText(chatCopy.messages.en.findings.status.open)).not.toBeInTheDocument()
  })

  test('the [N] opens the source it names, on every screen, and leaves the row shut', async () => {
    const user = userEvent.setup()
    const documents = buildCitationModel({
      citations: [{ id: 'c1', content: '', timestamp: new Date(), isCited: true, fileName: 'oib-rl_2.pdf', title: 'OIB-Richtlinie 2', page: 12, number: 1 }],
    })
    render(
      <AnswerCitations documents={documents} anchorPrefix="src-">
        <FindingsMatrix findings={findings} />
      </AnswerCitations>
    )
    const marker = screen.getByRole('button', { name: /OIB-Richtlinie 2/ })

    await user.click(marker)

    expect(marker).toHaveAttribute('aria-expanded', 'true')
    expect(screen.queryByTestId('finding-detail')).not.toBeInTheDocument()
  })

  test('marks what changed against the previous report and names what was dropped', () => {
    const previous: Findings = {
      v: 1,
      items: [
        {
          requirement: 'Feuerwiderstand tragender Bauteile',
          value: 'REI 90',
          status: 'met',
          grounding: 'sourced',
          citations: [],
        },
        { requirement: 'Barrierefreiheit', status: 'met', grounding: 'sourced', citations: [] },
      ],
    }
    render(<FindingsMatrix findings={findings} previous={previous} />)
    const marks = screen.getAllByTestId('finding-change').map((chip) => chip.textContent)
    expect(marks).toEqual([chatCopy.messages.en.findings.change.changed, chatCopy.messages.en.findings.change.new])
    expect(screen.getByTestId('findings-dropped')).toHaveTextContent('Barrierefreiheit')
  })

  test('an unsourced finding says so beside its status', () => {
    render(<FindingsMatrix findings={findings} />)
    expect(screen.getByText(chatCopy.messages.en.findings.grounding.open)).toBeInTheDocument()
  })

  test('a row with a comment is opened by a real control, reachable by keyboard', async () => {
    const user = userEvent.setup()
    render(<FindingsMatrix findings={findings} />)
    const toggle = screen.getByRole('button', { name: /Feuerwiderstand tragender Bauteile/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')

    toggle.focus()
    await user.keyboard('{Enter}')
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('finding-detail')).toBeInTheDocument()
    await user.keyboard('{Enter}')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
  })
})
