import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Activity, Component, useRef, useState, type ReactNode } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { loadPdfjs } from '../lib/pdfjs-runtime'
import type { LoadState, PassageHit } from '../components/pdf-document-view-helpers'
import type { PassageIndex } from '../lib/passage-highlight'
import { usePdfDocumentLoad } from './use-pdf-document-load'

const ONE_PAGE_PDF = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]>>endobj
trailer<</Root 1 0 R>>
%%EOF`

const PLAN_URL = 'https://app.archos.test/api/documents/plan/file'

type ServingWindow = { Response: typeof Response }
const happyDOM = (globalThis as unknown as { happyDOM: { settings: { fetch: { interceptor: unknown } } } }).happyDOM

const refusing = happyDOM.settings.fetch.interceptor

beforeAll(async () => {
  happyDOM.settings.fetch.interceptor = {
    beforeAsyncRequest: async ({ window }: { window: ServingWindow }) => new window.Response(ONE_PAGE_PDF),
  }
  const pdfjs = await loadPdfjs()
  pdfjs.GlobalWorkerOptions.workerSrc = import.meta.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')
})

afterAll(() => {
  happyDOM.settings.fetch.interceptor = refusing
})

class RouteErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    return this.state.error ? <p role="alert">{this.state.error.message}</p> : this.props.children
  }
}

const opened: PDFDocumentProxy[] = []

function Viewer({ src }: { src: string }) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [loadState, setLoadState] = useState<LoadState>('loading')
  const [, setHit] = useState<PassageHit | null>(null)
  const [, setMissed] = useState<number[]>([])
  const [, setDefaultAspect] = useState<number | null>(null)
  const [, setFirstPageWidth] = useState<number | null>(null)
  const [frame, setFrame] = useState({ width: 0, height: 0 })
  const pageIndexes = useRef(new Map<number, PassageIndex>())
  const foundRef = useRef(false)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  if (doc && !opened.includes(doc)) opened.push(doc)
  usePdfDocumentLoad({
    src,
    page: 1,
    highlight: undefined,
    password: null,
    attempt: 0,
    doc,
    setDoc,
    loadState,
    setLoadState,
    pageIndexes,
    foundRef,
    scrollRef,
    setHit,
    setMissed,
    setDefaultAspect,
    setFirstPageWidth,
    setFrame,
  })
  return (
    <div ref={scrollRef} data-testid="stage" data-width={frame.width}>
      <p data-testid="load-state">{loadState}</p>
    </div>
  )
}

const route = (mode: 'visible' | 'hidden', src: string) => (
  <RouteErrorBoundary>
    <Activity mode={mode}>
      <Viewer src={src} />
    </Activity>
  </RouteErrorBoundary>
)

describe('usePdfDocumentLoad', () => {
  it('reopens the document when a route Next kept hidden comes back, instead of calling the one it destroyed', async () => {
    const src = PLAN_URL
    const view = render(route('visible', src))
    await waitFor(() => expect(screen.getByTestId('load-state').textContent).toBe('ready'), { timeout: 10_000 })
    const first = opened[0]
    expect(first).toBeDefined()

    view.rerender(route('hidden', src))
    await first?.loadingTask.destroy()

    view.rerender(route('visible', src))

    await waitFor(() => expect(opened).toHaveLength(2), { timeout: 10_000 })
    expect(screen.queryByRole('alert')).toBeNull()
    await waitFor(() => expect(screen.getByTestId('load-state').textContent).toBe('ready'), { timeout: 10_000 })
    expect(opened[1]?.loadingTask.destroyed).toBe(false)
  }, 30_000)

  it('commits a new stage width before the observer returns, so the page moves once', async () => {
    let resize: ResizeObserverCallback = () => {}
    class HeldResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        resize = callback
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
    vi.stubGlobal('ResizeObserver', HeldResizeObserver)
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false)
    render(<Viewer src={PLAN_URL} />)
    await waitFor(() => expect(screen.getByTestId('load-state').textContent).toBe('ready'), { timeout: 10_000 })

    resize([{ contentRect: { width: 640, height: 480 } } as ResizeObserverEntry], {} as ResizeObserver)

    expect(screen.getByTestId('stage').dataset.width).toBe('640')
    vi.unstubAllGlobals()
  }, 30_000)
})
