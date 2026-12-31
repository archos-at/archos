import { act, fireEvent, render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { answerMessage, lookCard, lookItem } from '@/shared/cards/answer-places.fixtures'
import { noteAnswerSet, useHeldAnswerDraft } from '@/features/documents/answer-draft'
import { useChatStore } from '@/features/chat/store'
import { useAskedArea } from '@/features/chat/asked-area'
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
    useHeldAnswerDraft.setState({ held: null, bringing: null, setOnPlan: {} })
    useChatStore.setState({ currentConversation: { id: 'conv-1', messages: [] } as never })
    useAskedArea.setState({ words: {} })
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
    expect(peek.open).toHaveBeenCalledWith(expect.objectContaining({ documentId: DOC, projectId: 'proj-1', source: 'project' }))
    expect(fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([])
  })

  test('keeps its words on one line at a finger’s height, so a narrow chat wraps the row and never the press', async () => {
    serve(200, { draft: draft() })
    render(actions())

    expect(await screen.findByRole('button', { name: 'As annotation' })).toHaveClass('whitespace-nowrap', 'pointer-coarse:h-11')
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

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('The document could not be opened. Please try again.'))
    expect(useHeldAnswerDraft.getState().held).toBeNull()
  })

  test('offers the word from the letters at once, before the answer is stored, and waits out its 404 on the click', async () => {
    let reads = 0
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      reads += 1
      return (reads === 1
        ? { ok: false, status: 404, json: async () => ({ error: 'Not found', code: 'NOT_FOUND' }) }
        : { ok: true, status: 200, json: async () => ({ draft: draft() }) }) as Response
    })
    const user = userEvent.setup()
    render(actions())

    const word = screen.getByRole('button', { name: 'As annotation' })
    expect(fetch).not.toHaveBeenCalled()
    await user.click(word)

    await waitFor(() => expect(useHeldAnswerDraft.getState().held).toMatchObject({ documentId: DOC }), { timeout: 3000 })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  test('reads a fresh draft on every click, so a draft refused as version_changed is never set again', async () => {
    const versions = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222']
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () => ({ ok: true, status: 200, json: async () => ({ draft: draft({ versionId: versions.shift() }) }) }) as Response
    )
    const user = userEvent.setup()
    render(actions())

    await user.click(screen.getByRole('button', { name: 'As annotation' }))
    await waitFor(() => expect(useHeldAnswerDraft.getState().held?.answer.versionId).toBe('11111111-1111-4111-8111-111111111111'))
    await user.click(screen.getByRole('button', { name: 'As annotation' }))

    await waitFor(() => expect(useHeldAnswerDraft.getState().held?.answer.versionId).toBe('22222222-2222-4222-8222-222222222222'))
  })

  test('opens the annotation the answer already is, with it selected, and opens no second draft', async () => {
    serve(200, { draft: draft({ alreadySet: { id: 'a9', number: 7 } }) })
    const user = userEvent.setup()
    render(actions())

    await user.click(screen.getByRole('button', { name: 'As annotation' }))

    expect(await screen.findByRole('button', { name: 'Annotation 7' })).toBeEnabled()
    expect(useHeldAnswerDraft.getState().held).toBeNull()
    expect(useHeldAnswerDraft.getState().bringing).toMatchObject({ documentId: DOC, messageId: 'msg-1', set: { id: 'a9', number: 7 } })
    expect(peek.open).toHaveBeenCalledWith(expect.objectContaining({ documentId: DOC }))
  })

  test('names the annotation the person just set from the draft in the room of the word it replaces, and opens it on the next press without asking', async () => {
    const fetch = serve(200, { draft: draft() })
    const user = userEvent.setup()
    render(actions())
    const button = screen.getByRole('button', { name: 'As annotation' })

    act(() => noteAnswerSet('msg-1', DOC, { id: 'a4', number: 4 }))
    expect(within(button).getByText('As annotation')).toHaveAttribute('aria-hidden', 'true')
    await user.click(screen.getByRole('button', { name: 'Annotation 4' }))

    expect(useHeldAnswerDraft.getState().bringing).toMatchObject({ set: { id: 'a4', number: 4 } })
    expect(fetch.mock.calls.filter(([url]) => String(url).includes('/annotation?'))).toEqual([])
  })

  test('lets a press go that is still waiting out a 404 when its card goes away: no draft, no plan, no toast', async () => {
    serve(404, { error: 'Not found', code: 'NOT_FOUND' })
    const card = render(actions())
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      fireEvent.click(screen.getByRole('button', { name: 'As annotation' }))
      card.unmount()
      await act(() => vi.advanceTimersByTimeAsync(3000))
    } finally {
      vi.useRealTimers()
    }

    expect(useHeldAnswerDraft.getState().held).toBeNull()
    expect(peek.open).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
  })

  test('holds no draft when the person has moved to another conversation by the time the answer is read', async () => {
    let reads = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      reads += 1
      if (reads === 1) {
        useChatStore.setState({ currentConversation: { id: 'conv-2', messages: [] } as never })
        return { ok: false, status: 404, json: async () => ({ error: 'Not found', code: 'NOT_FOUND' }) } as Response
      }
      return { ok: true, status: 200, json: async () => ({ draft: draft() }) } as Response
    })
    const user = userEvent.setup()
    render(actions())

    await user.click(screen.getByRole('button', { name: 'As annotation' }))
    await waitFor(() => expect(reads).toBe(2), { timeout: 3000 })
    await waitFor(() => expect(screen.getByRole('button', { name: 'As annotation' })).toBeEnabled())

    expect(useHeldAnswerDraft.getState().held).toBeNull()
    expect(peek.open).not.toHaveBeenCalled()
  })

  test.each([
    ['may only read the document', 200, { draft: draft({ canSet: false }) }, 'You may not set annotations on this document.'],
    ['may not read the conversation', 403, { error: 'Forbidden', code: 'FORBIDDEN' }, 'The answer could not be read as an annotation. Try again in a moment.'],
  ])('tells a person who %s why, and holds no draft', async (_who, status, body, said) => {
    serve(status, body)
    const user = userEvent.setup()
    render(actions())

    await user.click(screen.getByRole('button', { name: 'As annotation' }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(said))
    expect(useHeldAnswerDraft.getState().held).toBeNull()
  })

  test('opens an answer about marked words on those words, with no spot to pick', async () => {
    const words = { documentId: DOC, text: 'Die Raumhöhe beträgt 2,50 m' }
    useAskedArea.setState({ words: { 'q-1': words } })
    useChatStore.setState({ currentConversation: { id: 'conv-1', messages: [{ id: 'q-1', role: 'user' }, { id: 'msg-1', role: 'assistant' }] } as never })
    serve(200, { draft: draft({ place: null }) })
    render(actions([]))

    await userEvent.setup().click(await screen.findByRole('button', { name: 'As annotation' }))

    await waitFor(() => expect(useHeldAnswerDraft.getState().held).toMatchObject({ documentId: DOC, place: { passage: { exact: words.text } } }))
    expect(toast).not.toHaveBeenCalled()
  })

  test('is not offered, nor asked about, for an answer that names no place on a document', () => {
    const fetch = serve(200, { draft: draft() })
    render(actions(lookedOnly.cards))
    expect(screen.queryByTestId('answer-as-annotation')).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })
})
