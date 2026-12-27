import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { FAKE_FRAME_WIDTH, fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { useAnswerOnPlan } from '@/features/chat/answer-on-plan'
import { useChatStore } from '@/features/chat/store'
import { answerMessage, lookCard, lookItem } from '@/shared/cards/answer-places.fixtures'
import { useFilePreviewStore } from '../../stores/file-preview-store'
import { useHeldAnswerDraft } from '../../answer-draft'
import { useDraftWritten } from '../review/thread-card/draft-written'
import { DocumentView } from './document-view'
import { mockFile } from './document-view.fixtures'

const pdf = vi.hoisted((): FakePdfState => ({ fail: false, pages: [], destroyed: 0 }))
const refused = vi.hoisted(() => ({ reason: 'already_set' }))
const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', async (importOriginal) => ({ ...(await importOriginal<typeof import('sonner')>()), toast }))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(pdf))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/chat',
  useSearchParams: () => new URLSearchParams(),
}))

const json = (body: unknown, status = 200): Response =>
  ({ ok: status < 400, status, json: async () => body }) as Response

const ANSWER = answerMessage('msg-1', [
  lookCard(
    'doc-1',
    [
      lookItem({ origin: 'answer', letter: 'A', region: [0.2, 0.3, 0.1, 0.1] }),
      lookItem({ origin: 'answer', letter: 'B', scope: 'point', point: [0.6, 0.6] }),
    ],
    [{ page: 1, rings: [{ region: [0.1, 0.1, 0.02, 0.02], unsure: false }, { region: [0.4, 0.4, 0.02, 0.02], unsure: true }] }]
  ),
])

const ISSUED = {
  versionId: 'v1',
  number: 1,
  current: true,
  titleBlock: { code: 'A', issuedOn: null },
  uploadedBy: 'user_anna',
  uploadedByName: 'Anna Berger',
  uploadedAt: '2026-11-01T00:00:00Z',
  currentFrom: '2026-11-01T00:00:00Z',
  note: null,
  review: null,
  brought: { changes: 0, correctionsDone: 0 },
}

const ANSWER_PATH = '/api/conversations/conv-1/messages/msg-1/annotation'
const VERSION = '33333333-3333-4333-8333-333333333333'
const sent: { path: string; body: unknown }[] = []

let restoreLayout = () => {}
beforeEach(() => {
  sent.length = 0
  refused.reason = 'already_set'
  toast.mockClear()
  pdf.fail = false
  pdf.pages = [{ items: [] }]
  restoreLayout = installLayoutObservers({ frameWidth: FAKE_FRAME_WIDTH, frameHeight: 1000, intersecting: true })
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url === ANSWER_PATH && init?.method === 'POST') {
      sent.push({ path: url, body: JSON.parse(String(init.body)) })
      return json({ error: 'refused', code: 'CONFLICT', details: { reason: refused.reason, annotationId: 'a9', number: 7 } }, 409)
    }
    if (url.endsWith('/annotations')) return json({ annotations: [], canAnnotate: true, canMeasure: false })
    if (url.split('?')[0]!.endsWith(`/documents/${mockFile.id}/revisions`)) return json({ documentId: mockFile.id, revisions: [ISSUED], nextCursor: null })
    if (url.endsWith('/preview')) return json({ url: 'https://example.test/plan.pdf', contentType: 'application/pdf' })
    return json({}, 404)
  })
  useAnswerOnPlan.setState({ picked: null, pointed: null })
  useHeldAnswerDraft.setState({ held: null, bringing: null, setOnPlan: {} })
  useChatStore.setState({ currentConversation: { id: 'conv-1', messages: [ANSWER] } as never })
  useFilePreviewStore.setState({ file: mockFile, mode: 'peek', hidden: false })
})
afterEach(() => {
  restoreLayout()
  vi.restoreAllMocks()
  useChatStore.setState({ currentConversation: null })
})

describe("the answer's places on the plan beside the chat (decision 16)", () => {
  it('letters each place the answer names and rings what a count found, dashed where unsure, in the one evidence ink', async () => {
    render(<DocumentView placement="beside" file={mockFile} projectId="proj-1" />)
    const layer = await screen.findByTestId('plan-answer-1')

    expect(within(layer).getAllByTestId('plan-answer-letter').map((letter) => letter.dataset.letter)).toEqual(['A', 'B'])
    const regions = within(layer).getAllByTestId('plan-answer-region')
    expect(regions).toHaveLength(2)
    const rings = within(layer).getAllByTestId('plan-answer-ring')
    expect(rings.map((ring) => ring.dataset.unsure ?? null)).toEqual([null, 'true'])
    for (const mark of rings) expect(mark.className).toContain('plan-evidence')
    for (const mark of [...rings, ...regions, ...within(layer).getAllByTestId('plan-answer-letter')]) {
      expect(mark.getAttribute('style') ?? '').not.toContain('--person')
    }
  })

  it('opens one counted place when its ring is pressed, and goes home when that is pressed again', async () => {
    render(<DocumentView placement="beside" file={mockFile} projectId="proj-1" />)
    const [ring] = await screen.findAllByTestId('plan-answer-ring')
    fireEvent.click(ring!)

    const opened = await screen.findByTestId('plan-answer-counted')
    expect(opened).toHaveAttribute('aria-pressed', 'true')
    expect(opened).toHaveAccessibleName('1 of 1')
    fireEvent.click(opened)
    expect(useAnswerOnPlan.getState().pointed).toBeNull()
  })

  it('points from a letter on the plan to the same letter in the answer, and lights the one the text points at', async () => {
    render(<DocumentView placement="beside" file={mockFile} projectId="proj-1" />)
    const [a] = await screen.findAllByTestId('plan-answer-letter')
    fireEvent.click(a!)

    expect(useAnswerOnPlan.getState().pointed).toMatchObject({ messageId: 'msg-1', letter: 'A', from: 'plan' })
    expect(a).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows nothing on the full page, where the chat is not beside the view', async () => {
    useFilePreviewStore.setState({ file: null, mode: 'modal', hidden: false })
    render(<DocumentView placement="page" file={mockFile} projectId="proj-1" />)
    await screen.findByTestId('plan-frame-layer-1')
    expect(screen.queryByTestId('plan-answer-1')).toBeNull()
  })
})

describe('„As annotation": the answer as a draft on its plan', () => {
  const hold = (place: { page: number; shape: 'region' | 'point'; x: number; y: number; w: number | null; h: number | null } | null) =>
    useHeldAnswerDraft.setState({
      held: {
        documentId: 'doc-1',
        body: 'Die Tür bei (A) ist zu schmal.',
        place,
        answer: { conversationId: 'conv-1', messageId: 'msg-1', versionId: VERSION },
        key: 1,
      },
    })

  it('opens the draft at the answer’s place, its text there to edit, for everyone who may open the plan', async () => {
    hold({ page: 1, shape: 'region', x: 0.2, y: 0.3, w: 0.1, h: 0.1 })
    render(<DocumentView placement="beside" file={mockFile} projectId="proj-1" />)

    expect(await screen.findByTestId('review-draft-body')).toHaveValue('Die Tür bei (A) ist zu schmal.')
    expect(useHeldAnswerDraft.getState().held).toBeNull()
    expect(within(screen.getByTestId('review-draft')).queryByTestId('thread-visibility')).toBeNull()
  })

  it('sets the edited draft through the answer, on the Fassung on screen, and says so when it already is one', async () => {
    hold({ page: 1, shape: 'region', x: 0.2, y: 0.3, w: 0.1, h: 0.1 })
    render(<DocumentView placement="beside" file={mockFile} projectId="proj-1" />)
    await screen.findByTestId('review-draft-body')

    fireEvent.click(screen.getByTestId('review-draft-add'))

    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]!.body).toMatchObject({
      documentId: 'doc-1',
      versionId: VERSION,
      body: 'Die Tür bei (A) ist zu schmal.',
      place: { page: 1, shape: 'region', x: 0.2, y: 0.3, w: 0.1, h: 0.1 },
      kind: 'defect',
    })
    expect(await screen.findByText('This answer is already an annotation on this document.')).toBeInTheDocument()
    expect(useHeldAnswerDraft.getState().setOnPlan).toEqual({ 'msg-1:doc-1': { id: 'a9', number: 7 } })
    expect(screen.queryByText('Someone just changed this annotation. You are seeing the current state now.')).toBeNull()
  })

  it('closes a draft read on a Fassung no longer current, and asks for a fresh press', async () => {
    refused.reason = 'version_changed'
    hold({ page: 1, shape: 'region', x: 0.2, y: 0.3, w: 0.1, h: 0.1 })
    render(<DocumentView placement="beside" file={mockFile} projectId="proj-1" />)
    await screen.findByTestId('review-draft-body')

    fireEvent.click(screen.getByTestId('review-draft-add'))

    await waitFor(() => expect(screen.queryByTestId('review-draft')).toBeNull())
    expect(toast).toHaveBeenCalledWith('This document has a newer revision since. Press “As annotation” again to read the answer on it.')
  })

  it('tells the plan once the person has changed the answer’s text, and not before', async () => {
    hold({ page: 1, shape: 'region', x: 0.2, y: 0.3, w: 0.1, h: 0.1 })
    const written = renderHook(() => useDraftWritten('doc-1'))
    render(<DocumentView placement="beside" file={mockFile} projectId="proj-1" />)
    const body = await screen.findByTestId('review-draft-body')
    expect(written.result.current).toBe(false)

    await userEvent.type(body, ' Bitte prüfen.')
    await waitFor(() => expect(written.result.current).toBe(true))
  })

  it('with no place, waits with the point tool for a click on the plan', async () => {
    hold(null)
    render(<DocumentView placement="beside" file={mockFile} projectId="proj-1" />)

    await waitFor(() => expect(screen.getByTestId('inline-annotate')).toHaveAttribute('aria-pressed', 'true'))
    expect(screen.queryByTestId('review-draft')).toBeNull()
    expect(useHeldAnswerDraft.getState().held).not.toBeNull()
  })
})
