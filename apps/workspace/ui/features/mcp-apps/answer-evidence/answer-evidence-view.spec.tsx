import { describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@/test-utils'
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
