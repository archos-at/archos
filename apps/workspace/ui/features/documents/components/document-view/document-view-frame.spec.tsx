import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { FAKE_FRAME_WIDTH, fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { useAnswerOnPlan } from '@/features/chat/answer-on-plan'
import { askFrameOn, dropAskFrame, takeAskFrame } from '@/features/chat/ask-frame'
import { keepAskedArea, useAskedArea } from '@/features/chat/asked-area'
import { useChatStore } from '@/features/chat/store'
import { answerMessage } from '@/shared/cards/answer-places.fixtures'
import { capturePosthog } from '@/lib/analytics/posthog'
import { useFilePreviewStore } from '../../stores/file-preview-store'
import { DocumentView } from './document-view'
import { mockFile } from './document-view.fixtures'
import { mark } from './document-view-marks.fixtures'

const pdf = vi.hoisted((): FakePdfState => ({ fail: false, pages: [], destroyed: 0 }))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(pdf))
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('@/features/knowledge/lib/picture-page', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/knowledge/lib/picture-page')>()),
  fetchPageDocument: async () => new TextEncoder().encode('%PDF-1.4\n'),
}))
vi.mock('sonner', () => ({ toast }))
vi.mock('@/lib/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics/posthog')>()),
  capturePosthog: vi.fn(),
}))

const nav = vi.hoisted(() => ({
  params: new URLSearchParams(),
  push: vi.fn<(href: string) => void>(),
  replace: vi.fn<(href: string) => void>(),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace, back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => nav.params,
}))

const json = (body: unknown, status = 200): Response =>
  ({ ok: status < 400, status, json: async () => body }) as Response

function serve({ canAnnotate = true, canMeasure = false, thread = 200, created = mark() } = {}) {
  const threads: string[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.endsWith('/annotations') && init?.method === 'POST') return json({ annotation: created }, 201)
    if (url.endsWith('/annotations')) return json({ annotations: [], canAnnotate, canMeasure })
    if (url.endsWith('/thread')) {
      threads.push(url)
      return thread === 200 ? json({ conversationId: 'conv-doc-1' }) : json({ error: 'No chat here', code: 'FORBIDDEN' }, thread)
    }
    if (url.endsWith('/preview')) return json({ url: 'https://example.test/plan.pdf', contentType: 'application/pdf' })
    return json({}, 404)
  })
  return { threads }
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

let restoreLayout = () => {}
beforeEach(() => {
  pdf.fail = false
  pdf.pages = [{ items: [] }]
  restoreLayout = installLayoutObservers({ frameWidth: FAKE_FRAME_WIDTH, frameHeight: 1000, intersecting: true })
  const rect = HTMLElement.prototype.getBoundingClientRect
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function measured(this: HTMLElement) {
    const sheet = this.dataset.testid?.startsWith('plan-frame-layer') || this.dataset.testid === 'review-capture'
    return sheet ? (SHEET as DOMRect) : rect.call(this)
  })
  nav.params = new URLSearchParams('doc=doc-1')
  nav.push.mockReset()
  vi.mocked(capturePosthog).mockClear()
  toast.error.mockClear()
  dropAskFrame()
  useAskedArea.setState({ area: null })
  useAnswerOnPlan.setState({ picked: null, pointed: null })
  useChatStore.setState({ currentConversation: null })
  useFilePreviewStore.setState({ file: null, mode: 'modal', hidden: false })
})
afterEach(() => {
  restoreLayout()
  window.matchMedia = realMatchMedia
  vi.restoreAllMocks()
})

const view = (props: Partial<ComponentProps<typeof DocumentView>> = {}) => (
  <DocumentView placement="page" file={mockFile} projectId="proj-1" {...props} />
)

async function drawFrame(from: [number, number], to: [number, number]) {
  const layer = await screen.findByTestId('plan-frame-layer-1')
  const sheet = layer.parentElement?.parentElement
  if (!sheet) throw new Error('the frame layer sits on no page')
  fireEvent.pointerDown(sheet, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: from[0], clientY: from[1] })
  fireEvent.pointerMove(window, { pointerId: 1, pointerType: 'mouse', clientX: to[0], clientY: to[1] })
  fireEvent.pointerUp(window, { pointerId: 1, pointerType: 'mouse', clientX: to[0], clientY: to[1] })
}

const framed = (outcome: string, started?: string) =>
  vi
    .mocked(capturePosthog)
    .mock.calls.filter(
      ([event, facts]) =>
        event === 'document_frame_drawn' && facts?.outcome === outcome && (!started || facts?.started === started)
    )

describe('a frame on the paper (decision 8)', () => {
  it('offers „Ask · Annotation" at its edge, and „Annotation" drafts one at the frame', async () => {
    serve()
    render(view())
    await drawFrame([100, 200], [400, 300])

    const offer = await screen.findByTestId('plan-frame-offer')
    expect(within(offer).getAllByRole('button').map((button) => button.textContent)).toEqual(['Ask', 'Annotation'])
    expect(screen.getByTestId('plan-frame')).toBeInTheDocument()

    fireEvent.click(within(offer).getByRole('button', { name: 'Annotation' }))
    expect(await screen.findByTestId('review-draft-region')).toBeInTheDocument()
    expect(screen.queryByTestId('plan-frame-offer')).toBeNull()
    expect(framed('annotated', 'drag')).toHaveLength(1)
  })

  it("on a page, „Ask\" opens the person's conversation about the document beside the view, carrying the frame", async () => {
    const { threads } = serve()
    render(view())
    await drawFrame([100, 200], [400, 300])
    fireEvent.click(await screen.findByRole('button', { name: 'Ask' }))

    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/app/projects/proj-1/chat?session=conv-doc-1'))
    expect(threads).toEqual(['/api/documents/doc-1/thread'])
    expect(askFrameOn('doc-1')?.region).toEqual({ page: 1, x: 0.1, y: 0.2, w: 0.3, h: 0.1 })
    expect(useFilePreviewStore.getState().mode).toBe('peek')
    expect(framed('asked', 'drag')).toHaveLength(1)
  })

  it('beside the chat, „Ask" keeps the frame for the question typed there, and Escape lets it go', async () => {
    serve()
    useFilePreviewStore.setState({ file: mockFile, mode: 'peek', hidden: false })
    render(view({ placement: 'beside' }))
    await drawFrame([100, 200], [400, 300])
    fireEvent.click(await screen.findByRole('button', { name: 'Ask' }))

    expect(nav.push).not.toHaveBeenCalled()
    expect(askFrameOn('doc-1')?.region).toEqual({ page: 1, x: 0.1, y: 0.2, w: 0.3, h: 0.1 })
    expect(await screen.findByRole('img', { name: 'Frame for the next question' })).toHaveAttribute(
      'data-testid',
      'plan-frame-held'
    )

    fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Escape' })
    expect(askFrameOn('doc-1')).toBeNull()
    expect(screen.queryByTestId('plan-frame-held')).toBeNull()
  })

  it('takes Enter for „Ask", and Escape lays an offered frame down as abandoned', async () => {
    serve()
    useFilePreviewStore.setState({ file: mockFile, mode: 'peek', hidden: false })
    render(view({ placement: 'beside' }))
    await drawFrame([100, 200], [400, 300])
    await screen.findByTestId('plan-frame-offer')
    fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Escape' })
    expect(screen.queryByTestId('plan-frame-offer')).toBeNull()
    expect(framed('abandoned')).toHaveLength(1)

    await drawFrame([100, 200], [400, 300])
    await screen.findByTestId('plan-frame-offer')
    fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Enter' })
    expect(askFrameOn('doc-1')).not.toBeNull()
  })

  it('offers only „Annotation" where asking is not possible, and nothing for a click', async () => {
    serve()
    render(view({ projectId: undefined }))
    await drawFrame([100, 200], [104, 203])
    expect(screen.queryByTestId('plan-frame-offer')).toBeNull()

    await drawFrame([100, 200], [400, 300])
    const offer = await screen.findByTestId('plan-frame-offer')
    expect(within(offer).getAllByRole('button').map((button) => button.textContent)).toEqual(['Annotation'])
  })

  it('draws no frame for a reader who may neither ask nor annotate', async () => {
    serve({ canAnnotate: false })
    render(view({ projectId: undefined }))
    await drawFrame([100, 200], [400, 300])
    expect(screen.queryByTestId('plan-frame-offer')).toBeNull()
  })

  it('on touch the bar carries „Measure", „Annotation" and „Ask" (decision 2), and a pointer has no „Ask" there', async () => {
    serve({ canMeasure: true })
    const { unmount } = render(view())
    await screen.findByTestId('inline-annotate')
    expect(screen.queryByTestId('plan-tool-ask')).toBeNull()
    unmount()

    media((query) => query === '(pointer: coarse)')
    render(view())
    await screen.findByTestId('plan-tool-ask')
    const bar = screen.getByTestId('plan-tools')
    expect(within(bar).getByTestId('plan-tool-measure')).toBeInTheDocument()
    expect(within(bar).getByTestId('inline-annotate')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('plan-tool-ask'))
    expect(screen.getByTestId('plan-tool-ask')).toHaveAttribute('aria-pressed', 'true')
    act(() => {
      fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Escape' })
    })
    expect(screen.getByTestId('plan-tool-ask')).toHaveAttribute('aria-pressed', 'false')
  })

  it('on touch „Ask" then a drag asks about the region dragged over, in the document\'s own conversation', async () => {
    media((query) => query === '(pointer: coarse)')
    const { threads } = serve()
    render(view())
    fireEvent.click(await screen.findByTestId('plan-tool-ask'))
    const capture = await screen.findByTestId('review-capture')
    fireEvent.pointerDown(capture, { button: 0, pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 200 })
    fireEvent.pointerMove(capture, { pointerId: 1, pointerType: 'touch', clientX: 400, clientY: 300 })
    fireEvent.pointerUp(capture, { pointerId: 1, pointerType: 'touch', clientX: 400, clientY: 300 })

    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/app/projects/proj-1/chat?session=conv-doc-1'))
    expect(threads).toEqual(['/api/documents/doc-1/thread'])
    expect(askFrameOn('doc-1')?.region).toMatchObject({ page: 1, x: 0.1, y: 0.2 })
  })

  it('on touch „Ask" in the bar asks at once about a frame already standing, with its region', async () => {
    media((query) => query === '(pointer: coarse)')
    const { threads } = serve()
    render(view())
    await screen.findByTestId('plan-tool-ask')
    await drawFrame([100, 200], [400, 300])
    await screen.findByTestId('plan-frame-offer')
    fireEvent.click(screen.getByTestId('plan-tool-ask'))

    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/app/projects/proj-1/chat?session=conv-doc-1'))
    expect(threads).toEqual(['/api/documents/doc-1/thread'])
    expect(askFrameOn('doc-1')?.region).toEqual({ page: 1, x: 0.1, y: 0.2, w: 0.3, h: 0.1 })
    expect(screen.getByTestId('plan-tool-ask')).toHaveAttribute('aria-pressed', 'false')
    expect(framed('asked')).toHaveLength(1)
  })
})

describe('the frame a sent question asked about, kept with its answer', () => {
  const FRAMED = { page: 1, x: 0.1, y: 0.2, w: 0.3, h: 0.1 }
  const question = (id: string) => answerMessage(id, [], 'user')
  const answer = (id: string) => answerMessage(id, [])
  const conversation = (id: string, messages: ReturnType<typeof answerMessage>[]) => ({ id, messages }) as never

  function besideTheChat(messages: ReturnType<typeof answerMessage>[]) {
    serve()
    useChatStore.setState({ currentConversation: conversation('conv-1', messages) })
    useFilePreviewStore.setState({ file: mockFile, mode: 'peek', hidden: false })
    render(view({ placement: 'beside' }))
  }

  async function askAndSend(questionId: string) {
    await drawFrame([100, 200], [400, 300])
    fireEvent.click(await screen.findByRole('button', { name: 'Ask' }))
    await screen.findByTestId('plan-frame-held')
    act(() => keepAskedArea(questionId, takeAskFrame('doc-1')))
  }

  it('stays on the plan once the question is sent, while the answer comes and after it is there', async () => {
    besideTheChat([question('q-1')])
    await askAndSend('q-1')

    expect(askFrameOn('doc-1')).toBeNull()
    expect(screen.queryByTestId('plan-frame-held')).toBeNull()
    const asked = await screen.findByRole('img', { name: 'Frame of the question asked' })
    expect(asked).toHaveAttribute('data-testid', 'plan-frame-asked')
    expect(asked.className).toContain('border-dashed')

    act(() => useChatStore.setState({ currentConversation: conversation('conv-1', [question('q-1'), answer('a-1')]) }))
    expect(screen.getByTestId('plan-frame-asked')).toBeInTheDocument()
  })

  it('goes with Escape, as the last step back', async () => {
    besideTheChat([question('q-1')])
    await askAndSend('q-1')
    await screen.findByTestId('plan-frame-asked')

    fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Escape' })
    expect(screen.queryByTestId('plan-frame-asked')).toBeNull()
    expect(useAskedArea.getState().area).toBeNull()
  })

  it('goes when a new frame is drawn, which is then the only frame on the plan', async () => {
    besideTheChat([question('q-1')])
    await askAndSend('q-1')
    await screen.findByTestId('plan-frame-asked')

    await drawFrame([500, 500], [700, 700])
    await screen.findByTestId('plan-frame-offer')
    expect(screen.queryByTestId('plan-frame-asked')).toBeNull()
    expect(useAskedArea.getState().area).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    expect(await screen.findByTestId('plan-frame-held')).toBeInTheDocument()
    expect(screen.queryByTestId('plan-frame-asked')).toBeNull()
  })

  it('goes when a new question is asked without a frame', async () => {
    besideTheChat([question('q-1'), question('q-2')])
    await askAndSend('q-1')
    await screen.findByTestId('plan-frame-asked')

    act(() => keepAskedArea('q-2', takeAskFrame('doc-1')))
    expect(screen.queryByTestId('plan-frame-asked')).toBeNull()
  })

  it("stands only with its own turn's places: not beside an older answer picked, nor in another conversation", async () => {
    besideTheChat([answer('a-0'), question('q-1')])
    await askAndSend('q-1')
    await screen.findByTestId('plan-frame-asked')

    act(() => useAnswerOnPlan.setState({ picked: 'a-0' }))
    expect(screen.queryByTestId('plan-frame-asked')).toBeNull()
    act(() => useAnswerOnPlan.setState({ picked: null }))
    expect(screen.getByTestId('plan-frame-asked')).toBeInTheDocument()

    act(() => useChatStore.setState({ currentConversation: conversation('conv-2', [question('q-9')]) }))
    expect(screen.queryByTestId('plan-frame-asked')).toBeNull()
  })

  it('never draws the area asked about another document, nor on the page with no chat beside it', async () => {
    serve()
    useChatStore.setState({ currentConversation: conversation('conv-1', [question('q-1')]) })
    useAskedArea.setState({ area: { documentId: 'doc-2', region: FRAMED, questionId: 'q-1' } })
    useFilePreviewStore.setState({ file: mockFile, mode: 'peek', hidden: false })
    const beside = render(view({ placement: 'beside' }))
    await screen.findByTestId('plan-frame-layer-1')
    expect(screen.queryByTestId('plan-frame-asked')).toBeNull()
    beside.unmount()

    useAskedArea.setState({ area: { documentId: 'doc-1', region: FRAMED, questionId: 'q-1' } })
    useFilePreviewStore.setState({ file: null, mode: 'modal', hidden: false })
    render(view())
    await screen.findByTestId('plan-frame-layer-1')
    expect(screen.queryByTestId('plan-frame-asked')).toBeNull()
  })
})

describe('the header\'s „Ask" (decision 4)', () => {
  it("opens the person's own conversation about the document beside the view, not the project chat", async () => {
    const { threads } = serve()
    render(view())
    fireEvent.click(await screen.findByTestId('document-view-ask'))

    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/app/projects/proj-1/chat?session=conv-doc-1'))
    expect(threads).toEqual(['/api/documents/doc-1/thread'])
    expect(useFilePreviewStore.getState().file?.id).toBe('doc-1')
    expect(useFilePreviewStore.getState().mode).toBe('peek')
    expect(askFrameOn('doc-1')).toBeNull()
  })

  it('is not offered beside the chat, where the conversation is already open', async () => {
    serve()
    useFilePreviewStore.setState({ file: mockFile, mode: 'peek', hidden: false })
    render(view({ placement: 'beside' }))
    await screen.findByTestId('plan-frame-layer-1')
    expect(screen.queryByTestId('document-view-ask')).toBeNull()
  })
})

describe('the frame, as the review found it should behave', () => {
  it('lets Enter press the word that has the focus, so „Annotation" is reachable from the keyboard', async () => {
    serve()
    useFilePreviewStore.setState({ file: mockFile, mode: 'peek', hidden: false })
    render(view({ placement: 'beside' }))
    await drawFrame([100, 200], [400, 300])
    const annotate = await screen.findByTestId('plan-frame-annotate')
    annotate.focus()
    fireEvent.keyDown(annotate, { key: 'Enter' })
    fireEvent.click(annotate)

    expect(await screen.findByTestId('review-draft-region')).toBeInTheDocument()
    expect(askFrameOn('doc-1')).toBeNull()
  })

  it('lays an offer down when a tool is taken up, so Enter no longer asks about a frame nobody sees', async () => {
    serve()
    useFilePreviewStore.setState({ file: mockFile, mode: 'peek', hidden: false })
    render(view({ placement: 'beside' }))
    await drawFrame([100, 200], [400, 300])
    await screen.findByTestId('plan-frame-offer')
    fireEvent.click(screen.getByTestId('inline-annotate'))

    await waitFor(() => expect(screen.queryByTestId('plan-frame-offer')).toBeNull())
    expect(framed('abandoned', 'drag')).toHaveLength(1)
    fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Enter' })
    expect(askFrameOn('doc-1')).toBeNull()
  })

  it('counts a frame left standing as abandoned when the view closes', async () => {
    serve()
    const { unmount } = render(view())
    await drawFrame([100, 200], [400, 300])
    await screen.findByTestId('plan-frame-offer')
    unmount()
    expect(framed('abandoned', 'drag')).toHaveLength(1)
  })

  it('says why when the person may not chat in the project, and holds no frame', async () => {
    const { threads } = serve({ thread: 403 })
    render(view())
    await drawFrame([100, 200], [400, 300])
    fireEvent.click(await screen.findByRole('button', { name: 'Ask' }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('You may not ask')))
    expect(threads).toHaveLength(1)
    expect(nav.push).not.toHaveBeenCalled()
    expect(askFrameOn('doc-1')).toBeNull()
  })

  it('offers „Ask" only to a person who may chat, never on an image, and beside a chat for an office document too', async () => {
    serve()
    const { unmount } = render(view({ lifecyclePermissions: ['project:view', 'project:documents:write'] }))
    await drawFrame([100, 200], [400, 300])
    expect(within(await screen.findByTestId('plan-frame-offer')).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Annotation',
    ])
    expect(screen.queryByTestId('document-view-ask')).toBeNull()
    unmount()

    media((query) => query === '(pointer: coarse)')
    nav.params = new URLSearchParams('doc=img-2')
    const photo = render(view({ file: { ...mockFile, id: 'img-2', filename: 'Baustelle.jpg', contentType: 'image/jpeg' } }))
    await screen.findByTestId('inline-annotate')
    expect(screen.queryByTestId('plan-tool-ask')).toBeNull()
    photo.unmount()
    window.matchMedia = realMatchMedia

    useFilePreviewStore.setState({ file: mockFile, mode: 'peek', hidden: false })
    render(view({ placement: 'beside', projectId: undefined }))
    await drawFrame([100, 200], [400, 300])
    expect(within(await screen.findByTestId('plan-frame-offer')).getByRole('button', { name: 'Ask' })).toBeInTheDocument()
  })

  it('records a frame drawn with a word in hand as started from the word', async () => {
    media((query) => query === '(pointer: coarse)')
    serve()
    render(view())
    fireEvent.click(await screen.findByTestId('inline-annotate'))
    const capture = await screen.findByTestId('review-capture')
    fireEvent.pointerDown(capture, { button: 0, pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 200 })
    fireEvent.pointerMove(capture, { pointerId: 1, pointerType: 'touch', clientX: 400, clientY: 300 })
    fireEvent.pointerUp(capture, { pointerId: 1, pointerType: 'touch', clientX: 400, clientY: 300 })

    expect(await screen.findByTestId('review-draft-region')).toBeInTheDocument()
    expect(framed('annotated', 'word')).toHaveLength(1)
  })

  it('hands the focus to the new pin once „Place" sets the mark in the sheet beside a chat', async () => {
    serve({ created: mark({ id: 'ann-new', shape: 'region', x: 0.1, y: 0.2, w: 0.3, h: 0.1, body: 'Brüstung prüfen' }) })
    render(view({ placement: 'beside' }))
    await drawFrame([100, 200], [400, 300])
    fireEvent.click(within(await screen.findByTestId('plan-frame-offer')).getByRole('button', { name: 'Annotation' }))
    const sheet = await screen.findByTestId('review-card-sheet')
    fireEvent.change(within(sheet).getByTestId('review-draft-body'), { target: { value: 'Brüstung prüfen' } })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Place' }))

    await waitFor(() => expect(within(screen.getByTestId('review-card-sheet')).getByTestId('review-thread')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByTestId('review-pin')).toHaveFocus())
  })

  it('steps back the tool before a frame held for the chat, and gives the focus back to the plan', async () => {
    serve()
    useFilePreviewStore.setState({ file: mockFile, mode: 'peek', hidden: false })
    render(view({ placement: 'beside' }))
    await drawFrame([100, 200], [400, 300])
    await screen.findByTestId('plan-frame-offer')
    fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Escape' })
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('file-preview-well')))

    await drawFrame([100, 200], [400, 300])
    fireEvent.click(await screen.findByRole('button', { name: 'Ask' }))
    fireEvent.click(screen.getByTestId('inline-annotate'))
    fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Escape' })
    expect(screen.getByTestId('inline-annotate')).toHaveAttribute('aria-pressed', 'false')
    expect(askFrameOn('doc-1')).not.toBeNull()
    fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Escape' })
    expect(askFrameOn('doc-1')).toBeNull()
  })

  it('drops a held frame when the peek is put away', async () => {
    serve()
    useFilePreviewStore.setState({ file: mockFile, mode: 'peek', hidden: false })
    render(view({ placement: 'beside' }))
    await drawFrame([100, 200], [400, 300])
    fireEvent.click(await screen.findByRole('button', { name: 'Ask' }))
    expect(askFrameOn('doc-1')).not.toBeNull()

    act(() => useFilePreviewStore.setState({ hidden: true }))
    await waitFor(() => expect(askFrameOn('doc-1')).toBeNull())
  })
})

function watchSheetResize(): () => void {
  let resize = () => {}
  class SheetObserver {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(target: Element): void {
      const tell = () =>
        this.callback(
          [{ target, contentRect: { width: FAKE_FRAME_WIDTH, height: 1000 } } as unknown as ResizeObserverEntry],
          this as unknown as ResizeObserver
        )
      if (target instanceof HTMLElement && target.dataset.testid === 'plan-frame-layer-1') resize = tell
      tell()
    }
    unobserve(): void {}
    disconnect(): void {}
  }
  globalThis.ResizeObserver = SheetObserver as unknown as typeof ResizeObserver
  return () => act(() => resize())
}

describe('the frame wherever the view stands (QA D11, D16)', () => {
  it('draws on the page inside the dialog the view lives in, while a control on the page still stops a frame', async () => {
    serve()
    render(
      <div role="dialog" aria-modal="true" aria-label="Einreichplan">
        {view()}
      </div>
    )
    await drawFrame([100, 200], [400, 300])
    const offer = await screen.findByTestId('plan-frame-offer')
    expect(screen.getByTestId('plan-frame')).toBeInTheDocument()

    fireEvent.pointerDown(within(offer).getByRole('button', { name: 'Ask' }), {
      button: 0,
      pointerId: 2,
      pointerType: 'mouse',
      clientX: 250,
      clientY: 310,
    })
    fireEvent.pointerMove(window, { pointerId: 2, pointerType: 'mouse', clientX: 600, clientY: 700 })
    expect(screen.queryByTestId('plan-frame-drawing')).toBeNull()
    fireEvent.pointerUp(window, { pointerId: 2, pointerType: 'mouse', clientX: 600, clientY: 700 })
  })

  it('offers under the frame after a zoom to 400 % and a fit, from the page as laid out, not as the zoom drew it', async () => {
    serve()
    const page = { laid: 1000, drawn: 1 }
    const isSheet = (node: HTMLElement) => node.dataset.testid === 'plan-frame-layer-1'
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function laid(this: HTMLElement) {
      return isSheet(this) ? page.laid : 0
    })
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function laid(this: HTMLElement) {
      return isSheet(this) ? page.laid : 0
    })
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function drawn(this: HTMLElement) {
      if (this.dataset.testid === 'review-capture') return SHEET as DOMRect
      if (!isSheet(this)) return Element.prototype.getBoundingClientRect.call(this)
      const side = page.laid * page.drawn
      return { ...SHEET, width: side, height: side, right: side, bottom: side } as DOMRect
    })
    const resizeSheet = watchSheetResize()
    useFilePreviewStore.setState({ file: mockFile, mode: 'peek', hidden: false })
    render(view({ placement: 'beside' }))
    await screen.findByTestId('plan-frame-layer-1')

    Object.assign(page, { laid: 4000, drawn: 0.25 })
    resizeSheet()
    page.drawn = 1
    Object.assign(page, { laid: 1000, drawn: 4 })
    resizeSheet()
    page.drawn = 1

    await drawFrame([100, 200], [400, 300])
    const offer = await screen.findByTestId('plan-frame-offer')
    expect({ left: offer.style.left, top: offer.style.top }).toEqual({ left: '250px', top: '308px' })
  })
})
