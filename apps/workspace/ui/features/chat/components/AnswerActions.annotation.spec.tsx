import { render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { answerMessage, lookCard, lookItem } from '@/features/documents/lib/answer-places.fixtures'
import { AnswerActions } from './AnswerActions'

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast }))
vi.mock('@/lib/analytics/posthog', () => ({ capturePosthog: vi.fn() }))

const DOC = 'doc-1'
const placed = answerMessage('msg-1', [lookCard(DOC, [lookItem({ origin: 'answer', letter: 'A', region: [0.2, 0.3, 0.1, 0.1] })])])
const lookedOnly = answerMessage('msg-1', [lookCard(DOC, [lookItem({ origin: 'look', region: [0.2, 0.3, 0.1, 0.1] })])])

const actions = (cards = placed.cards) => (
  <AnswerActions content="Die Tür :place[A]." body="Die Tür :place[A]." documents={[]} cards={cards} conversationId="conv-1" messageId="msg-1" />
)

function serve(status: number) {
  return vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () => ({ ok: status < 400, status, json: async () => ({}) }) as Response)
}

describe('„As annotation" on an answer about a plan (decision 15)', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => vi.restoreAllMocks())

  test('sets the answer on its document as an ordinary annotation everyone sees, once', async () => {
    const fetch = serve(201)
    const user = userEvent.setup()
    render(actions())

    await user.click(screen.getByRole('button', { name: 'As annotation' }))

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Set on the plan as an annotation, visible to everyone.'))
    expect(fetch).toHaveBeenCalledWith('/api/conversations/conv-1/messages/msg-1/annotation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ documentId: DOC }),
    })
    expect(screen.getByTestId('answer-as-annotation')).toBeDisabled()
  })

  test('says so when the answer names no place to set it at, and may be tried again', async () => {
    serve(422)
    const user = userEvent.setup()
    render(actions())

    await user.click(screen.getByRole('button', { name: 'As annotation' }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('The answer names no place on the plan to set it at.'))
    expect(screen.getByTestId('answer-as-annotation')).toBeEnabled()
  })

  test('is not offered for an answer that names no place on a document', () => {
    render(actions(lookedOnly.cards))
    expect(screen.queryByTestId('answer-as-annotation')).toBeNull()
  })
})
