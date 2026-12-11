import { act, render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { answerMessage, lookCard, lookItem } from '@/shared/cards/answer-places.fixtures'
import { noteAnswerSet, useHeldAnswerDraft } from '@/features/documents/answer-draft'
import { AnswerActions } from './AnswerActions'

const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast }))
vi.mock('@/lib/analytics/posthog', () => ({ capturePosthog: vi.fn() }))
const peek = vi.hoisted(() => ({ open: vi.fn(async (_target: unknown) => true) }))
vi.mock('@/features/documents/lib/open-filed-document', () => ({ openDocumentPeek: peek.open }))

const DOC = 'doc-1'
const VERSION = '33333333-3333-4333-8333-333333333333'
const DRAFT_PATH = `/api/conversations/conv-1/messages/msg-1/annotation?documentId=${DOC}`
const PLACE = { page: 1, shape: 'region', x: 0.2, y: 0.3, w: 0.1, h: 0.1 }
const placed = answerMessage('msg-1', [lookCard(DOC, [lookItem({ origin: 'answer', letter: 'A', region: [0.2, 0.3, 0.1, 0.1] })])])
const lookedOnly = answerMessage('msg-1', [lookCard(DOC, [lookItem({ origin: 'look', region: [0.2, 0.3, 0.1, 0.1] })])])

const actions = (cards = placed.cards) => (
  <AnswerActions
    content="Die Tür :place[A]."
    body="Die Tür :place[A]."
    documents={[]}
    cards={cards}
    conversationId="conv-1"
    messageId="msg-1"
    projectId="proj-1"
  />
)

const draft = (over: Record<string, unknown> = {}) => ({
  documentId: DOC,
  versionId: VERSION,
  body: 'Die Tür bei (A) ist zu schmal.',
  place: PLACE,
  canSet: true,
  alreadySet: null,
  ...over,
})

function serve(status: number, body: unknown = {}) {
  return vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () => ({ ok: status < 400, status, json: async () => body }) as Response)
}

describe('„As annotation" on an answer about a plan', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    peek.open.mockResolvedValue(true)
    useHeldAnswerDraft.setState({ held: null, setOnPlan: {} })
  })
  afterEach(() => vi.restoreAllMocks())

  test('opens the answer as a draft on its plan, prefilled for the person to edit and set', async () => {
    const fetch = serve(200, { draft: draft() })
    const user = userEvent.setup()
    render(actions())

    await user.click(await screen.findByRole('button', { name: 'As annotation' }))

    expect(fetch).toHaveBeenCalledWith(DRAFT_PATH, { method: 'GET' })
    expect(useHeldAnswerDraft.getState().held).toMatchObject({
      documentId: DOC,
      body: 'Die Tür bei (A) ist zu schmal.',
      place: PLACE,
      answer: { conversationId: 'conv-1', messageId: 'msg-1', versionId: VERSION },
    })
    expect(peek.open).toHaveBeenCalledWith({ documentId: DOC, projectId: 'proj-1', source: 'project' })
    expect(fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([])
  })

  test('asks for the spot when the answer names no place, the draft waiting for a click on the plan', async () => {
    serve(200, { draft: draft({ place: null }) })
    const user = userEvent.setup()
    render(actions())

    await user.click(await screen.findByRole('button', { name: 'As annotation' }))

    expect(useHeldAnswerDraft.getState().held).toMatchObject({ place: null, body: 'Die Tür bei (A) ist zu schmal.' })
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Click the spot on the plan where the annotation goes.'))
  })

  test('says so when the plan does not open, and holds no draft', async () => {
    serve(200, { draft: draft() })
    peek.open.mockResolvedValue(false)
    const user = userEvent.setup()
    render(actions())

    await user.click(await screen.findByRole('button', { name: 'As annotation' }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('The plan could not be opened.'))
    expect(useHeldAnswerDraft.getState().held).toBeNull()
  })

  test('names the annotation the answer already is, and opens no second draft', async () => {
    serve(200, { draft: draft({ alreadySet: { id: 'a9', number: 7 } }) })
    render(actions())

    expect(await screen.findByRole('button', { name: 'Annotation 7' })).toBeDisabled()
  })

  test('names the annotation the person just set from the draft', async () => {
    serve(200, { draft: draft() })
    render(actions())
    await screen.findByRole('button', { name: 'As annotation' })

    act(() => noteAnswerSet('msg-1', DOC, 4))

    expect(screen.getByRole('button', { name: 'Annotation 4' })).toBeDisabled()
  })

  test.each([
    ['may only read the document', 200, { draft: draft({ canSet: false }) }],
    ['may not read the document', 404, { error: 'Not found', code: 'NOT_FOUND' }],
    ['may not read the conversation', 403, { error: 'Forbidden', code: 'FORBIDDEN' }],
  ])('is not offered to a person who %s', async (_who, status, body) => {
    const fetch = serve(status, body)
    render(actions())

    await waitFor(() => expect(fetch).toHaveBeenCalledWith(DRAFT_PATH, { method: 'GET' }))
    expect(screen.queryByTestId('answer-as-annotation')).toBeNull()
  })

  test('is not offered, nor asked about, for an answer that names no place on a document', () => {
    const fetch = serve(200, { draft: draft() })
    render(actions(lookedOnly.cards))
    expect(screen.queryByTestId('answer-as-annotation')).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })
})
