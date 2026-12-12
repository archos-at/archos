import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { FAKE_FRAME_WIDTH, fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { useAnswerOnPlan } from '@/features/chat/answer-on-plan'
import { askFrameOn, dropAskFrame, holdAskFrame } from '@/features/chat/ask-frame'
import { useAskedArea, type AskedArea } from '@/features/chat/asked-area'
import { useWebSocketChat } from '@/features/chat/hooks/use-websocket-chat'
import { canvasBeside, canvasStepBack } from '@/shared/canvas-beside'
import { useChatStore } from '@/features/chat/store'
import type { ChatMessage, Conversation } from '@/features/chat/types'
import { sheetRevision } from '@/lib/documents/sheet-revisions-wire.fixtures'
import type { PlanRevision } from '@/shared/cards/answer-places'
import { answerMessage, lookCard, lookItem } from '@/shared/cards/answer-places.fixtures'
import { useFilePreviewStore } from '../../stores/file-preview-store'
import { DocumentView } from './document-view'
import { mockFile } from './document-view.fixtures'
import { mark } from './document-view-marks.fixtures'
import { usePlanAnswer } from './plan-answer'
import { useAskedAreaShown } from './plan-frame'

const pdf = vi.hoisted((): FakePdfState => ({ fail: false, pages: [], destroyed: 0 }))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(pdf))
vi.mock('@/features/knowledge/lib/picture-page', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/knowledge/lib/picture-page')>()),
  fetchPageDocument: async () => new TextEncoder().encode('%PDF-1.4\n'),
}))
vi.mock('@/lib/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics/posthog')>()),
  capturePosthog: vi.fn(),
}))
const nav = vi.hoisted(() => ({ params: new URLSearchParams() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/chat',
  useSearchParams: () => nav.params,
}))
vi.mock('@/adapters/api/turn-socket', () => ({
  createTurnSocket: () => ({
    connect: async () => {},
    close: () => {},
    reconnect: () => {},
    send: () => false,
    accepts: () => false,
  }),
}))
vi.mock('@/adapters/api/conversations-client', () => ({
  conversationsClient: {
    list: async () => [],
    get: async () => undefined,
    create: async () => undefined,
    delete: async () => undefined,
    listMessages: async () => [],
    createMessage: async () => undefined,
    updateMessageProvenance: async () => undefined,
    updateMessageStages: async () => undefined,
    updateMessagePromptState: async () => undefined,
    cutStoppedAnswer: async () => undefined,
    generateTitle: async () => undefined,
    newestFrameAge: async () => null,
  },
}))
vi.mock('@/adapters/auth', () => ({
  useAuth: () => ({ user: { id: 'user-1', name: 'Max' }, authRequired: false, isLoading: false }),
}))
vi.mock('@/shared/hooks/use-backend-health', () => ({
  checkBackendHealthCached: vi.fn(async () => true),
  invalidateHealthCache: vi.fn(),
}))

const json = (body: unknown, status = 200): Response => ({ ok: status < 400, status, json: async () => body }) as Response

const C = sheetRevision(3, { current: true, uploadedAt: '2026-01-01T00:00:00Z', titleBlock: { code: 'C', issuedOn: null } })
const B = sheetRevision(2, { uploadedAt: '2025-11-01T00:00:00Z', titleBlock: { code: 'B', issuedOn: null } })

function serve({ marks = [] as ReturnType<typeof mark>[] } = {}) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.endsWith('/annotations')) return json({ annotations: marks, canAnnotate: true, canMeasure: false })
    if (url.split('?')[0]!.endsWith(`/documents/${mockFile.id}/revisions`)) {
      return json({ documentId: mockFile.id, revisions: [C, B], nextCursor: null })
    }
    if (url.endsWith('/preview')) return json({ url: 'https://example.test/plan.pdf', contentType: 'application/pdf' })
    return json({}, 404)
  })
}

const realMatchMedia = window.matchMedia
function media(matches: (query: string) => boolean) {
  window.matchMedia = ((query: string) => ({
    matches: matches(query),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  })) as unknown as typeof window.matchMedia
}

const SHEET = { left: 0, top: 0, width: 1000, height: 1000, right: 1000, bottom: 1000, x: 0, y: 0, toJSON: () => ({}) }
const FRAMED = { page: 1, x: 0.1, y: 0.2, w: 0.3, h: 0.1 }

const question = (id: string) => answerMessage(id, [], 'user') as unknown as ChatMessage
const answer = (id: string) => answerMessage(id, []) as unknown as ChatMessage
const lettered = (id: string, revisionId: string | null = null) =>
  answerMessage(id, [
    lookCard(mockFile.id, [lookItem({ origin: 'answer', letter: 'A', region: [0.6, 0.6, 0.1, 0.1], revision_id: revisionId })]),
  ]) as unknown as ChatMessage

function chatWith(messages: ChatMessage[]) {
  const current: Conversation = {
    id: 'conv-1',
    userId: 'user-1',
    title: 'Grundriss EG',
    messages,
    createdAt: new Date('2026-12-11T08:00:00Z'),
    updatedAt: new Date('2026-12-11T08:00:00Z'),
  }
  useChatStore.setState({ currentUserId: 'user-1', conversations: [current], currentConversation: current })
}

const askedArea = (over: Partial<AskedArea> = {}): AskedArea => ({
  documentId: mockFile.id,
  region: FRAMED,
  drawnOn: C.versionId,
  questionId: 'q-1',
  askedAt: new Date('2026-12-11T09:00:00Z'),
  ...over,
})

let restoreLayout = () => {}
beforeEach(() => {
  localStorage.clear()
  pdf.fail = false
  pdf.pages = [{ items: [] }]
  restoreLayout = installLayoutObservers({ frameWidth: FAKE_FRAME_WIDTH, frameHeight: 1000, intersecting: true })
  const rect = HTMLElement.prototype.getBoundingClientRect
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function measured(this: HTMLElement) {
    const sheet = this.dataset.testid?.startsWith('plan-frame-layer') || this.dataset.testid === 'review-capture'
    return sheet ? (SHEET as DOMRect) : rect.call(this)
  })
  dropAskFrame()
  useAskedArea.setState({ area: null })
  useAnswerOnPlan.setState({ picked: null, pointed: null })
  useChatStore.setState({
    conversations: [],
    currentConversation: null,
    turns: {},
    isStreaming: false,
    isLoading: false,
    currentUserMessageId: null,
    composerSubject: null,
    resumableTurn: null,
    pendingInteraction: null,
  })
  useFilePreviewStore.setState({ file: mockFile, mode: 'peek', hidden: false })
})
afterEach(() => {
  restoreLayout()
  window.matchMedia = realMatchMedia
  vi.restoreAllMocks()
})

const besideTheChat = (props: Partial<ComponentProps<typeof DocumentView>> = {}) =>
  render(<DocumentView placement="beside" file={mockFile} projectId="proj-1" {...props} />)

async function drawFrame(from: [number, number], to: [number, number]) {
  const layer = await screen.findByTestId('plan-frame-layer-1')
  const sheet = layer.parentElement?.parentElement
  if (!sheet) throw new Error('the frame layer sits on no page')
  fireEvent.pointerDown(sheet, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: from[0], clientY: from[1] })
  fireEvent.pointerMove(window, { pointerId: 1, pointerType: 'mouse', clientX: to[0], clientY: to[1] })
  fireEvent.pointerUp(window, { pointerId: 1, pointerType: 'mouse', clientX: to[0], clientY: to[1] })
}

const escape = () => fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Escape' })

describe('the frame a sent question asked about, through the chat that sends it', () => {
  it('stays on the plan once „Ask" is sent, while the answer comes and after, and Escape lays it down with the document still open', async () => {
    serve()
    chatWith([])
    besideTheChat()
    const chat = renderHook(() => useWebSocketChat())

    await drawFrame([100, 200], [400, 300])
    fireEvent.click(await screen.findByRole('button', { name: 'Ask' }))
    await screen.findByRole('img', { name: 'Frame for the next question' })
    act(() => void chat.result.current.sendMessage('Welche Tür ist das?'))

    const asked = await screen.findByRole('img', { name: 'Frame of the question asked' })
    expect(asked).toHaveAttribute('data-testid', 'plan-frame-asked')
    expect(asked.className).toContain('border-dashed')
    expect(screen.queryByTestId('plan-frame-held')).toBeNull()
    expect(askFrameOn(mockFile.id)).toBeNull()
    const sent = useChatStore.getState().currentConversation!.messages
    expect(useAskedArea.getState().area).toMatchObject({ documentId: mockFile.id, region: FRAMED, questionId: sent.at(-1)!.id })

    act(() => chatWith([...sent, lettered('a-1')]))
    expect(await screen.findByTestId('plan-answer-1')).toBeInTheDocument()
    expect(screen.getByTestId('plan-frame-asked')).toBeInTheDocument()

    expect(escape()).toBe(false)
    expect(screen.queryByTestId('plan-frame-asked')).toBeNull()
    expect(useAskedArea.getState().area).toBeNull()
    expect(screen.getByTestId('document-view')).toBeInTheDocument()
  })

  it('goes when the next question is sent without a frame', async () => {
    serve()
    chatWith([])
    besideTheChat()
    const chat = renderHook(() => useWebSocketChat())
    await drawFrame([100, 200], [400, 300])
    fireEvent.click(await screen.findByRole('button', { name: 'Ask' }))
    act(() => void chat.result.current.sendMessage('Welche Tür ist das?'))
    await screen.findByTestId('plan-frame-asked')

    act(() => void chat.result.current.sendMessage('Und allgemein?'))
    expect(screen.queryByTestId('plan-frame-asked')).toBeNull()
    expect(useAskedArea.getState().area).toBeNull()
  })
})

describe('Escape with the asked area on the plan', () => {
  it('lays down a selected pin first, then the frame held for the chat, then the asked area, one press each, and never closes the document', async () => {
    serve({ marks: [mark()] })
    chatWith([question('q-1')])
    useAskedArea.setState({ area: askedArea() })
    besideTheChat()
    await screen.findByTestId('plan-frame-asked')
    act(() => void holdAskFrame(mockFile.id, { region: { page: 1, x: 0.5, y: 0.5, w: 0.2, h: 0.2 }, drawnOn: C.versionId }))
    fireEvent.click(await screen.findByTestId('review-pin'))
    await screen.findByTestId('review-thread')

    escape()
    await waitFor(() => expect(screen.queryByTestId('review-thread')).toBeNull())
    expect(screen.getByTestId('plan-frame-held')).toBeInTheDocument()
    expect(screen.getByTestId('plan-frame-asked')).toBeInTheDocument()

    escape()
    expect(screen.queryByTestId('plan-frame-held')).toBeNull()
    expect(screen.getByTestId('plan-frame-asked')).toBeInTheDocument()

    expect(escape()).toBe(false)
    expect(screen.queryByTestId('plan-frame-asked')).toBeNull()
    expect(screen.getByTestId('document-view')).toBeInTheDocument()
  })
})

describe('Escape from the empty chat beside the plan', () => {
  it('reaches the plan, which lays down the asked area, then lets the press go with the document still open', async () => {
    serve()
    chatWith([question('q-1')])
    useAskedArea.setState({ area: askedArea() })
    besideTheChat()
    await screen.findByTestId('plan-frame-asked')
    expect(canvasBeside()).toMatchObject({ documentId: mockFile.id, fileName: mockFile.filename })

    let stepped = false
    act(() => {
      stepped = canvasStepBack()
    })
    expect(stepped).toBe(true)
    expect(screen.queryByTestId('plan-frame-asked')).toBeNull()

    act(() => {
      stepped = canvasStepBack()
    })
    expect(stepped).toBe(false)
    expect(screen.getByTestId('document-view')).toBeInTheDocument()
    expect(useFilePreviewStore.getState()).toMatchObject({ file: mockFile, hidden: false })
  })

  it('names no plan once the peek is laid aside', async () => {
    serve()
    chatWith([])
    besideTheChat()
    await screen.findByTestId('plan-frame-layer-1')
    expect(canvasBeside()?.documentId).toBe(mockFile.id)

    act(() => useFilePreviewStore.setState({ hidden: true }))
    expect(canvasBeside()).toBeNull()
    expect(canvasStepBack()).toBe(false)
  })

  it('leaves an Anmerkung with words in it standing, so a press meant for the chat loses no writing', async () => {
    serve()
    chatWith([])
    besideTheChat()
    await drawFrame([100, 200], [400, 300])
    fireEvent.click(within(await screen.findByTestId('plan-frame-offer')).getByRole('button', { name: 'Annotation' }))
    const sheet = await screen.findByTestId('review-card-sheet')
    fireEvent.change(within(sheet).getByTestId('review-draft-body'), { target: { value: 'Brüstung prüfen' } })

    let stepped = true
    act(() => {
      stepped = canvasStepBack()
    })
    expect(stepped).toBe(false)
    expect(within(screen.getByTestId('review-card-sheet')).getByTestId('review-draft-body')).toHaveValue('Brüstung prüfen')
  })

  it('still lays down an Anmerkung nobody has written in yet', async () => {
    serve()
    chatWith([])
    besideTheChat()
    await drawFrame([100, 200], [400, 300])
    fireEvent.click(within(await screen.findByTestId('plan-frame-offer')).getByRole('button', { name: 'Annotation' }))
    await screen.findByTestId('review-draft-body')

    let stepped = false
    act(() => {
      stepped = canvasStepBack()
    })
    expect(stepped).toBe(true)
    expect(screen.queryByTestId('review-draft-body')).toBeNull()
  })
})

describe('a new frame, wherever it is drawn', () => {
  it('drops the area asked about another document, which Escape on this one leaves standing', async () => {
    serve()
    chatWith([question('q-1')])
    useAskedArea.setState({ area: askedArea({ documentId: 'doc-2' }) })
    besideTheChat()
    await screen.findByTestId('plan-frame-layer-1')

    escape()
    expect(useAskedArea.getState().area).not.toBeNull()

    await drawFrame([100, 200], [400, 300])
    await screen.findByTestId('plan-frame-offer')
    expect(useAskedArea.getState().area).toBeNull()
  })

  it('drops it when drawn with a word in hand on a touch screen', async () => {
    media((query) => query === '(pointer: coarse)')
    serve()
    chatWith([question('q-1')])
    useAskedArea.setState({ area: askedArea({ documentId: 'doc-2' }) })
    besideTheChat()
    fireEvent.click(await screen.findByTestId('inline-annotate'))
    const capture = await screen.findByTestId('review-capture')
    fireEvent.pointerDown(capture, { button: 0, pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 200 })
    fireEvent.pointerMove(capture, { pointerId: 1, pointerType: 'touch', clientX: 400, clientY: 300 })
    fireEvent.pointerUp(capture, { pointerId: 1, pointerType: 'touch', clientX: 400, clientY: 300 })

    expect(await screen.findByTestId('review-draft-region')).toBeInTheDocument()
    expect(useAskedArea.getState().area).toBeNull()
  })

  it('is then the only frame on the plan, and „Ask" holds it for the next question', async () => {
    serve()
    chatWith([question('q-1')])
    useAskedArea.setState({ area: askedArea() })
    besideTheChat()
    await screen.findByTestId('plan-frame-asked')

    await drawFrame([500, 500], [700, 700])
    await screen.findByTestId('plan-frame-offer')
    expect(screen.queryByTestId('plan-frame-asked')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    expect(await screen.findByTestId('plan-frame-held')).toBeInTheDocument()
    expect(screen.queryByTestId('plan-frame-asked')).toBeNull()
  })
})

describe('the answer the asked area stands with', () => {
  it("stands beside its own answer's letters, never beside the answer to a colleague's later question in the shared conversation", async () => {
    serve()
    chatWith([question('q-1'), lettered('a-1')])
    useAskedArea.setState({ area: askedArea() })
    besideTheChat()
    expect(await screen.findByTestId('plan-frame-asked')).toBeInTheDocument()
    expect(screen.getByTestId('plan-answer-1')).toBeInTheDocument()

    act(() => chatWith([question('q-1'), lettered('a-1'), question('q-2'), lettered('a-2')]))
    await waitFor(() => expect(screen.queryByTestId('plan-frame-asked')).toBeNull())
    expect(screen.getByTestId('plan-answer-1')).toBeInTheDocument()
  })

  it('stays when an older answer with no places on this plan is picked, and goes for one with places', async () => {
    serve()
    chatWith([question('q-0'), answer('a-0'), question('q-1'), lettered('a-1')])
    useAskedArea.setState({ area: askedArea() })
    besideTheChat()
    await screen.findByTestId('plan-frame-asked')

    act(() => useAnswerOnPlan.setState({ picked: 'a-0' }))
    expect(screen.getByTestId('plan-frame-asked')).toBeInTheDocument()
    expect(screen.getByTestId('plan-answer-1')).toBeInTheDocument()

    act(() => chatWith([question('q-0'), lettered('a-0'), question('q-1'), lettered('a-1')]))
    expect(screen.queryByTestId('plan-frame-asked')).toBeNull()
    act(() => useAnswerOnPlan.setState({ picked: null }))
    expect(screen.getByTestId('plan-frame-asked')).toBeInTheDocument()
  })

  it('stays while its answer streams though the answer before is still lettered, and goes in another conversation', async () => {
    serve()
    chatWith([question('q-0'), lettered('a-0'), question('q-1')])
    useAskedArea.setState({ area: askedArea() })
    besideTheChat()
    expect(await screen.findByTestId('plan-frame-asked')).toBeInTheDocument()

    act(() => useChatStore.setState({ currentConversation: { id: 'conv-2', messages: [question('q-9')] } as unknown as Conversation }))
    expect(screen.queryByTestId('plan-frame-asked')).toBeNull()
  })

  it('never draws the area asked about another document, nor on the page with no chat beside it', async () => {
    serve()
    chatWith([question('q-1')])
    useAskedArea.setState({ area: askedArea({ documentId: 'doc-2' }) })
    const beside = besideTheChat()
    await screen.findByTestId('plan-frame-layer-1')
    expect(screen.queryByTestId('plan-frame-asked')).toBeNull()
    beside.unmount()

    useAskedArea.setState({ area: askedArea() })
    useFilePreviewStore.setState({ file: null, mode: 'modal', hidden: false })
    render(<DocumentView placement="page" file={mockFile} projectId="proj-1" />)
    await screen.findByTestId('plan-frame-layer-1')
    expect(screen.queryByTestId('plan-frame-asked')).toBeNull()
  })
})

describe('the Fassung the frame was drawn on', () => {
  it('draws the asked area only on that Fassung of the plan beside the chat', async () => {
    serve()
    chatWith([question('q-1')])
    useAskedArea.setState({ area: askedArea({ drawnOn: C.versionId }) })
    besideTheChat()
    expect(await screen.findByTestId('plan-frame-asked')).toBeInTheDocument()

    act(() => useAskedArea.setState({ area: askedArea({ drawnOn: B.versionId }) }))
    expect(screen.queryByTestId('plan-frame-asked')).toBeNull()
    act(() => useAskedArea.setState({ area: askedArea({ drawnOn: C.versionId }) }))
    expect(screen.getByTestId('plan-frame-asked')).toBeInTheDocument()
  })

  it('hides with the letters when Fassung B is on screen, and both come back on C', () => {
    const onC: PlanRevision = { versionId: C.versionId, from: new Date(C.currentFrom), until: null }
    const onB: PlanRevision = { versionId: B.versionId, from: new Date(B.currentFrom), until: new Date(C.currentFrom) }
    chatWith([question('q-1'), lettered('a-1', C.versionId)])
    useAskedArea.setState({ area: askedArea({ drawnOn: C.versionId }) })
    const look = vi.fn()
    function usePlanBesideChat(revision: PlanRevision) {
      const shown = usePlanAnswer(mockFile.id, { enabled: true, look, revision, targeted: true })
      const asked = useAskedAreaShown(mockFile.id, { besideChat: true, answer: shown, revision })
      return { letters: shown?.places.map((place) => place.letter) ?? [], asked }
    }
    const plan = renderHook(({ revision }) => usePlanBesideChat(revision), { initialProps: { revision: onC } })
    expect(plan.result.current).toEqual({ letters: ['A'], asked: FRAMED })

    plan.rerender({ revision: onB })
    expect(plan.result.current).toEqual({ letters: [], asked: null })

    plan.rerender({ revision: onC })
    expect(plan.result.current).toEqual({ letters: ['A'], asked: FRAMED })
  })
})
