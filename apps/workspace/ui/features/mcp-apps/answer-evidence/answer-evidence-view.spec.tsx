import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { answerOf, specApp } from '../host/spec-app'
import { AnswerEvidenceView } from './answer-evidence-view'

const show = (ask: Record<string, unknown>) => {
  const host = specApp(() => answerOf({}))
  render(<AnswerEvidenceView app={host.app} result={answerOf(ask)} />)
  return host
}

describe('AnswerEvidenceView', () => {
  it('shows how sure the answer is and opens a source at its page', async () => {
    const { openLink } = show({
      state: 'completed',
      answer: { confidence: { level: 'low', reason: 'Only one source.' }, sources: [{ name: 'OIB-Richtlinie 4', clause: 'Pkt. 2.4.3', page: 6, url: 'https://app.example.test/p/1' }] },
    })
    expect(screen.getByText('Confidence: low')).toBeInTheDocument()
    expect(screen.getByText('Only one source.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /OIB-Richtlinie 4.*Pkt\. 2\.4\.3.*p\. 6/ }))
    expect(openLink).toHaveBeenCalledWith({ url: 'https://app.example.test/p/1' })
  })

  it('draws the cited page of a document the office holds, and asks for none otherwise', async () => {
    const picture = { content: [{ type: 'resource' as const, resource: { uri: 'x', mimeType: 'image/jpeg', blob: 'QUJD' } }] }
    const { app, calls } = specApp(() => picture)
    const sources = [
      { name: 'Schnitt.pdf', page: 2, kind: 'project', storedDocumentId: 'd-1', url: 'https://app.example.test/p/1' },
      { name: 'OIB-Richtlinie 4', page: 6, kind: 'building_law', url: 'https://app.example.test/p/2' },
    ]
    const { container } = render(<AnswerEvidenceView app={app} result={answerOf({ state: 'completed', answer: { sources } })} />)
    await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', 'data:image/jpeg;base64,QUJD'))
    expect(container.querySelectorAll('img')).toHaveLength(1)
    expect(calls).toEqual([['answer-evidence-page', { id: 'd-1', page: 2, longSide: 1000 }]])
  })

  const passage = { name: 'Brandschutz.pdf', page: 3, kind: 'project', storedDocumentId: 'd-1', numbers: [1], quote: 'mindestens 1,20 m', regions: [{ box: [0.1, 0.4, 0.5, 0.42] }], url: 'https://app.example.test/p/1' }
  const law = { name: 'OIB-Richtlinie 4', clause: 'Pkt. 2.4', kind: 'building_law', numbers: [2, 3], quote: 'Hauptgänge 1,20 m', url: 'https://app.example.test/p/2' }
  const cited = (answer: object, ask: object = {}) => ({ state: 'completed', question: 'How wide?', ...ask, answer: { text: 'It must be 1.20 m wide [1].\n\nThe guideline agrees [2, 3], see `[1]` and [9].\n\n## Sources\n\n[1] Brandschutz.pdf', sources: [law, passage], ...answer } })
  const marker = (number: number) => screen.getAllByTestId('answer-evidence-marker').find((one) => one.textContent === String(number)) as HTMLElement

  it('opens each number at the passage it stands for, marked on its page, the first one already', async () => {
    const picture = { content: [{ type: 'resource' as const, resource: { uri: 'x', mimeType: 'image/jpeg', blob: 'QUJD' } }] }
    const { app, told } = specApp(() => picture)
    render(<AnswerEvidenceView app={app} result={answerOf(cited({}))} />)
    expect(screen.getAllByTestId('answer-evidence-marker').map((one) => one.textContent)).toEqual(['1', '2', '3'])
    expect(marker(1)).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('answer-evidence-passage')).toHaveTextContent('“mindestens 1,20 m”')
    await waitFor(() => expect(screen.getAllByTestId('page-mark')).toHaveLength(1))
    expect(screen.getByTestId('answer-evidence-text')).not.toHaveTextContent('Sources')

    await userEvent.click(marker(3))
    expect(screen.getByTestId('answer-evidence-passage')).toHaveTextContent('“Hauptgänge 1,20 m”')
    expect(marker(2)).toHaveAttribute('aria-expanded', 'false')
    expect(told.at(-1)).toContain('citation [3]')
    await userEvent.click(marker(3))
    expect(screen.queryByTestId('answer-evidence-passage')).toBeNull()
  })

  it('looks a passage up in its document when the answer names no place on the page', async () => {
    const { regions, ...unplaced } = passage
    const { app, calls } = specApp((name) => (name === 'answer-evidence-place' ? answerOf(cited({ text: null, sources: [{ ...unplaced, regions, page: 4 }] })) : { content: [{ type: 'resource' as const, resource: { uri: 'x', blob: 'QUJD' } }] }))
    render(<AnswerEvidenceView app={app} result={answerOf(cited({ sources: [unplaced] }))} />)
    await waitFor(() => expect(screen.getAllByTestId('page-mark')).toHaveLength(1))
    expect(calls[0]).toEqual(['answer-evidence-place', { quotes: [{ documentId: 'd-1', page: 3, quote: 'mindestens 1,20 m' }] }])
    expect(screen.getByTestId('answer-evidence-passage')).toHaveTextContent('p. 4')
  })

  it('asks the assistant about the open passage, and to settle what nothing backs', async () => {
    const { asked } = show(cited({ doubts: [{ statement: 'The door opens inward.', reason: 'No source says so.' }] }))
    await userEvent.click(within(screen.getByTestId('answer-evidence-passage')).getByTestId('ask-about'))
    expect(asked[0]).toContain('Brandschutz.pdf, p. 3')
    expect(asked[0]).toContain('How wide?')
    await userEvent.click(within(screen.getByTestId('answer-evidence-doubts')).getByTestId('ask-about'))
    expect(asked[1]).toContain('The door opens inward.')
  })

  it('counts the quotes of an assistant’s own answer that stand in the documents, and opens the one that does not', () => {
    show(cited({ sources: [{ ...passage, verdict: 'verbatim' }, { ...law, verdict: 'absent' }] }, { author: 'assistant' }))
    expect(screen.getByTestId('answer-evidence-checked')).toHaveTextContent('1 of 2 quotes')
    expect(screen.queryByTestId('answer-evidence-confidence')).toBeNull()
    expect(screen.getByTestId('answer-evidence-verdict')).toHaveTextContent('These words are not in the document.')
    expect(marker(2)).toHaveAttribute('aria-expanded', 'true')
  })

  it('says when no document backs the answer', () => {
    show({ state: 'completed', answer: {} })
    expect(screen.getByTestId('answer-evidence-unsourced')).toBeInTheDocument()
  })

  it('leaves out a card it cannot read and keeps the rest', () => {
    show({ state: 'completed', answer: { drawnCards: [{ type: 'stair_diagram' }], sources: [] } })
    expect(screen.getByTestId('answer-evidence-unsourced')).toBeInTheDocument()
  })

  it('is one line while the answer is worked on, and the reason when there is none', () => {
    show({ state: 'working', answer: null })
    expect(screen.getByTestId('answer-evidence-working')).toBeInTheDocument()
    show({ state: 'failed', reason: 'The model was busy.', answer: null })
    expect(screen.getByTestId('answer-evidence-none')).toHaveTextContent('The model was busy.')
  })
})
