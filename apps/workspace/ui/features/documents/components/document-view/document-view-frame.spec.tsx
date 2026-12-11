import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { FAKE_FRAME_WIDTH, fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { askFrameOn, dropAskFrame } from '@/features/chat/lib/ask-frame'
import { capturePosthog } from '@/lib/analytics/posthog'
import { useFilePreviewStore } from '../../stores/file-preview-store'
import { DocumentView } from './document-view'
import { mockFile } from './document-view.fixtures'

const pdf = vi.hoisted((): FakePdfState => ({ fail: false, pages: [], destroyed: 0 }))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(pdf))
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

function serve({ canAnnotate = true, canMeasure = false } = {}) {
  const threads: string[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.endsWith('/annotations')) return json({ annotations: [], canAnnotate, canMeasure })
    if (url.endsWith('/thread')) {
      threads.push(url)
      return json({ conversationId: 'conv-doc-1' })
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
  dropAskFrame()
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

const framed = (outcome: string) =>
  vi.mocked(capturePosthog).mock.calls.filter(([event, facts]) => event === 'document_frame_drawn' && facts?.outcome === outcome)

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
    expect(framed('annotate')).toHaveLength(1)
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
    expect(framed('ask')).toHaveLength(1)
  })

  it('beside the chat, „Ask" keeps the frame for the question typed there, and Escape lets it go', async () => {
    serve()
    useFilePreviewStore.setState({ file: mockFile, mode: 'peek', hidden: false })
    render(view({ placement: 'beside' }))
    await drawFrame([100, 200], [400, 300])
    fireEvent.click(await screen.findByRole('button', { name: 'Ask' }))

    expect(nav.push).not.toHaveBeenCalled()
    expect(askFrameOn('doc-1')?.region).toEqual({ page: 1, x: 0.1, y: 0.2, w: 0.3, h: 0.1 })
    expect(await screen.findByTestId('plan-frame-asked')).toBeInTheDocument()

    fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Escape' })
    expect(askFrameOn('doc-1')).toBeNull()
    expect(screen.queryByTestId('plan-frame-asked')).toBeNull()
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
