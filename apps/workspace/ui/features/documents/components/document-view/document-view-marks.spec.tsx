import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { FAKE_FRAME_WIDTH, fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import type { AnnotationView } from '@/lib/annotations/types'
import type { SnapTargets } from '@/lib/drawing-tape/snap-wire'
import type { TapeMeasurement } from '@/lib/drawing-tape/wire'
import { HOVER_QUERY } from '../inline-mark-peek'
import { DocumentView } from './document-view'
import { mockFile, openDetails } from './document-view.fixtures'

const pdf = vi.hoisted((): FakePdfState => ({ fail: false, pages: [], destroyed: 0 }))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(pdf))
vi.mock('@/features/knowledge/lib/picture-page', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/knowledge/lib/picture-page')>()),
  fetchPageDocument: async () => new TextEncoder().encode('%PDF-1.4\n'),
}))

const nav = vi.hoisted(() => ({
  params: new URLSearchParams(),
  push: vi.fn<(href: string) => void>(),
  replace: vi.fn<(href: string) => void>(),
  back: vi.fn<() => void>(),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace, back: nav.back, refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => nav.params,
}))

const mark = (overrides: Partial<AnnotationView> = {}): AnnotationView => ({
  id: 'ann-1',
  documentId: 'doc-1',
  number: 1,
  page: 1,
  shape: 'point',
  x: 0.25,
  y: 0.5,
  w: null,
  h: null,
  kind: 'defect',
  body: 'Tür ohne Feuerwiderstandsklasse',
  basis: null,
  authorKind: 'person',
  status: 'open',
  assigneeUserId: null,
  assigneeName: null,
  dueOn: null,
  revisionNumber: 1,
  onCurrentRevision: true,
  createdBy: 'user_anna',
  createdByName: 'Anna Berger',
  createdAt: '2026-10-01T08:00:00.000Z',
  updatedAt: '2026-10-01T08:00:00.000Z',
  acceptedBy: null,
  acceptedByName: null,
  closedBy: null,
  closedByName: null,
  closedAt: null,
  delegatedBy: null,
  delegatedByName: null,
  delegatedAt: null,
  replies: [],
  canEdit: true,
  canDelete: true,
  ...overrides,
})

const json = (body: unknown, status = 200): Response =>
  ({ ok: status < 400, status, json: async () => body }) as Response

const TARGETS: SnapTargets = {
  documentId: 'doc-1',
  versionId: 'ver-1',
  page: 1,
  widthPt: 1000,
  heightPt: 1000,
  widthMm: 420,
  heightMm: 297,
  rotation: 0,
  scan: false,
  vertices: [],
  segments: [],
  totalSegments: 0,
  truncated: false,
  scales: [{ region: null, state: 'verified', source: 'calibration', metresPerShare: [10, 10], ratio: 100 }],
}

const READING: TapeMeasurement = {
  quantity: 'length',
  value: 3,
  unit: 'm',
  low: 2.98,
  high: 3.02,
  provenance: 'vector_verified',
  scaleState: 'verified',
  scaleRatio: 100,
  printed: null,
  verdict: null,
  reasons: [],
  points: [],
}

function serve(
  marks: AnnotationView[] | 'error',
  { canAnnotate = true, canMeasure = false, canCalibrate = null as boolean | null, scaled = true } = {}
) {
  const calls = { annotations: 0, measured: [] as unknown[] }
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.includes('/snap-targets')) return json({ targets: scaled ? TARGETS : { ...TARGETS, scales: [] } })
    if (canCalibrate !== null && url.includes('/calibrations')) {
      return json({ calibrations: [], nextCursor: null, versionId: '11111111-1111-4111-8111-111111111111', canCalibrate })
    }
    if (url.endsWith('/measure')) {
      calls.measured.push(JSON.parse(String(init?.body)))
      return json({ measurement: READING })
    }
    if (url.endsWith('/annotations')) {
      calls.annotations += 1
      if (marks === 'error') return json({ error: 'down' }, 500)
      return json({ annotations: marks, canAnnotate, canMeasure })
    }
    if (url.endsWith('/preview')) {
      return json(
        url.includes('img-')
          ? { url: 'https://example.test/diagram.png' }
          : { url: 'https://example.test/plan.pdf', contentType: 'application/pdf' }
      )
    }
    return json({}, 404)
  })
  return calls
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
const phone = (query: string) => query.includes('40rem')

let restoreLayout = () => {}
beforeEach(() => {
  pdf.fail = false
  pdf.pages = [{ items: [] }]
  restoreLayout = installLayoutObservers({ frameWidth: FAKE_FRAME_WIDTH, intersecting: true })
  nav.params = new URLSearchParams('doc=doc-1')
  nav.push.mockReset()
  nav.replace.mockReset()
  nav.back.mockReset()
})
afterEach(() => {
  restoreLayout()
  window.matchMedia = realMatchMedia
  vi.restoreAllMocks()
})

const view = (props: Partial<ComponentProps<typeof DocumentView>> = {}) => (
  <DocumentView placement="page" file={mockFile} projectId="proj-1" {...props} />
)
const pressed = (testId: string) => screen.getByTestId(testId).getAttribute('aria-pressed')

describe('the drawing layer is the view', () => {
  it('has no door to a second mode, and no enlarged viewer', async () => {
    serve([])
    render(view())
    await screen.findByTestId('inline-annotate')

    expect(screen.queryByRole('button', { name: 'Open review' })).toBeNull()
    expect(screen.queryByRole('button', { name: /open large preview/i })).toBeNull()
    expect(screen.queryByTestId('review-mode')).toBeNull()
  })

  it('„Annotation" takes the pin in hand on the page, and leaves the address alone', async () => {
    serve([])
    render(view())
    fireEvent.click(await screen.findByTestId('inline-annotate'))

    expect(pressed('inline-annotate')).toBe('true')
    expect(nav.push).not.toHaveBeenCalled()
    expect(nav.replace).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('inline-annotate'))
    expect(pressed('inline-annotate')).toBe('false')
  })

  it('takes the pin on a photo as on a PDF', async () => {
    serve([])
    nav.params = new URLSearchParams('doc=img-2')
    render(view({ file: { ...mockFile, id: 'img-2', filename: 'Baustelle.jpg', contentType: 'image/jpeg' } }))
    fireEvent.click(await screen.findByTestId('inline-annotate'))

    expect(pressed('inline-annotate')).toBe('true')
    expect(screen.queryByAltText('Baustelle.jpg')).toBeNull()
  })

  it('offers „Rooms" beside „Measure", the tape in its room mode, until the rooms of FLAE-UI take its place', async () => {
    serve([], { canMeasure: true })
    render(view())
    fireEvent.click(await screen.findByTestId('plan-tool-room'))

    expect(pressed('plan-tool-room')).toBe('true')
    expect(pressed('plan-tool-measure')).toBe('false')
    fireEvent.click(screen.getByTestId('plan-tool-measure'))
    expect(pressed('plan-tool-measure')).toBe('true')
    expect(pressed('plan-tool-room')).toBe('false')
    fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Escape' })
    expect(pressed('plan-tool-measure')).toBe('false')
  })

  it('offers „Measure" beside „Annotation" to a reader who may measure, and Escape lays the tool down', async () => {
    serve([], { canMeasure: true })
    render(view())
    fireEvent.click(await screen.findByTestId('plan-tool-measure'))

    expect(pressed('plan-tool-measure')).toBe('true')
    expect(pressed('inline-annotate')).toBe('false')
    fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Escape' })
    expect(pressed('plan-tool-measure')).toBe('false')
  })

  it('steps a scale being set back on Escape one layer at a time, its panel next, before it lays Messen down, on a touch screen too', async () => {
    media((query) => query === '(pointer: coarse)')
    serve([], { canMeasure: true, canCalibrate: true, scaled: false })
    render(view())
    fireEvent.click(await screen.findByTestId('plan-tool-measure'))
    await waitFor(() => expect(screen.getByTestId('scale-button')).toBeEnabled())
    fireEvent.click(screen.getByTestId('scale-button'))
    fireEvent.click(await screen.findByTestId('calibration-start'))
    const dock = await screen.findByTestId('calibration-step-dock')
    expect(within(dock).getByTestId('calibration-steps')).toHaveAttribute('data-step', 'firstPoint')

    fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Escape' })
    expect(screen.queryByTestId('calibration-steps')).toBeNull()
    expect(await screen.findByTestId('scale-popover')).toBeInTheDocument()
    expect(pressed('plan-tool-measure')).toBe('true')

    fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('scale-popover')).toBeNull())
    expect(pressed('plan-tool-measure')).toBe('true')

    fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Escape' })
    expect(pressed('plan-tool-measure')).toBe('false')
  })

  it('measures the moment Messen is taken: two clicks and Enter make a length, and „As annotation" writes it into a draft', async () => {
    restoreLayout()
    restoreLayout = installLayoutObservers({ frameWidth: FAKE_FRAME_WIDTH, frameHeight: 1000, intersecting: true })
    const rect = HTMLElement.prototype.getBoundingClientRect
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function measured(this: HTMLElement) {
      return this.dataset.testid?.startsWith('measure-capture')
        ? ({ left: 0, top: 0, width: 1000, height: 1000, right: 1000, bottom: 1000, x: 0, y: 0, toJSON: () => ({}) } as DOMRect)
        : rect.call(this)
    })
    const calls = serve([], { canMeasure: true })
    render(view())
    fireEvent.click(await screen.findByTestId('plan-tool-measure'))
    const capture = await screen.findByTestId('measure-capture-1')

    fireEvent.click(capture, { clientX: 100, clientY: 100 })
    fireEvent.click(capture, { clientX: 400, clientY: 100 })
    expect(calls.measured).toEqual([])
    fireEvent.keyDown(capture, { key: 'Enter' })

    const chip = await screen.findByTestId('measure-value')
    expect(calls.measured).toEqual([{ page: 1, operation: 'distance', points: [[0.1, 0.1], [0.4, 0.1]] }])
    expect(within(chip).getByText('3.00 m')).toBeInTheDocument()
    expect(screen.queryByTestId('plan-scale-line')).toBeNull()

    fireEvent.click(within(chip).getByRole('button', { name: 'As annotation' }))
    expect(await screen.findByTestId('review-draft-body')).toHaveValue('3.00 m')
    expect(screen.queryByTestId('measure-value')).toBeNull()
  })

  it('offers neither word to a reader who may not set marks', async () => {
    serve([], { canAnnotate: false, canMeasure: true })
    render(view())
    openDetails()
    await screen.findByTestId('annotations-summary-empty')
    expect(screen.queryByTestId('inline-annotate')).toBeNull()
    expect(screen.queryByTestId('plan-tool-measure')).toBeNull()
  })

  it('beside the conversation, ⤢ still opens the document as a page', async () => {
    serve([])
    const onExpand = vi.fn()
    render(view({ placement: 'beside', onExpand }))

    fireEvent.click(screen.getByTestId('document-view-expand'))

    expect(onExpand).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('document-view-ask')).toBeNull()
  })
})

describe('a mark on the page', () => {
  it('opens its thread beside the pin when clicked, and Escape closes it', async () => {
    serve([mark()])
    render(view())
    fireEvent.click(await screen.findByTestId('review-pin'))

    const thread = await screen.findByTestId('review-thread')
    expect(thread).toHaveTextContent('Tür ohne Feuerwiderstandsklasse')
    expect(screen.queryByTestId('review-card-sheet')).toBeNull()

    fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('review-thread')).toBeNull())
  })

  it('shows its words when the pointer rests on the pin, with nothing to open', async () => {
    media((query) => query === HOVER_QUERY)
    serve([mark()])
    render(view())
    fireEvent.pointerEnter(await screen.findByTestId('review-pin'))

    const peek = await screen.findByTestId('inline-mark-peek')
    expect(peek).toHaveTextContent('Tür ohne Feuerwiderstandsklasse')
    expect(peek).toHaveTextContent('Anna Berger')
    expect(within(peek).queryByRole('button')).toBeNull()
  })

  it('stays a click on a touch screen', async () => {
    media(() => false)
    serve([mark()])
    render(view())
    fireEvent.pointerEnter(await screen.findByTestId('review-pin'))
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(screen.queryByTestId('inline-mark-peek')).toBeNull()
  })
})

describe('a link to a mark opens the view at it', () => {
  it('opens the thread of the linked mark, and keeps the link in the url so a reload lands there again', async () => {
    serve([mark(), mark({ id: 'ann-2', number: 2, body: 'Brüstung zu niedrig' })])
    nav.params = new URLSearchParams('doc=doc-1&review=1&mark=ann-2')
    render(view())

    expect(await screen.findByTestId('review-thread')).toHaveTextContent('Brüstung zu niedrig')
    expect(screen.queryByTestId('review-mode')).toBeNull()
    expect(nav.replace).not.toHaveBeenCalled()
    expect(nav.push).not.toHaveBeenCalled()
  })

  it('lands again when the same link comes twice, because closing the card takes the mark off the url and keeps the rest', async () => {
    serve([mark(), mark({ id: 'ann-2', number: 2, body: 'Brüstung zu niedrig' })])
    nav.params = new URLSearchParams('doc=doc-1&review=1&mark=ann-2&back=%2Fapp%2Fprojects%2Fproj-1%2Fopen')
    nav.replace.mockImplementation((href) => {
      nav.params = new URLSearchParams(href.split('?')[1] ?? '')
    })
    const { rerender } = render(view())
    expect(await screen.findByTestId('review-thread')).toHaveTextContent('Brüstung zu niedrig')

    fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('review-thread')).toBeNull())
    expect(nav.replace.mock.lastCall?.[0]).toBe('/app/projects/proj-1/files?doc=doc-1&review=1&back=%2Fapp%2Fprojects%2Fproj-1%2Fopen')
    rerender(view())

    nav.params = new URLSearchParams('doc=doc-1&review=1&mark=ann-2')
    rerender(view())
    expect(await screen.findByTestId('review-thread')).toHaveTextContent('Brüstung zu niedrig')
  })

  it('arms the pin for a link that hands one over', async () => {
    serve([])
    nav.params = new URLSearchParams('doc=doc-1&review=1&tool=point')
    render(view())
    await waitFor(() => expect(pressed('inline-annotate')).toBe('true'))
  })

  it('opens a review link without a mark as the plain view', async () => {
    serve([mark()])
    nav.params = new URLSearchParams('doc=doc-1&review=1')
    render(view())
    await screen.findByTestId('review-pin')
    expect(screen.queryByTestId('review-thread')).toBeNull()
    expect(pressed('inline-annotate')).toBe('false')
  })

  it('leaves a link to another document alone', async () => {
    serve([mark()])
    nav.params = new URLSearchParams('doc=doc-9&review=1&mark=ann-1')
    render(view())
    await screen.findByTestId('review-pin')
    expect(screen.queryByTestId('review-thread')).toBeNull()
  })
})

describe('the marks in Details', () => {
  it('shows a mark on the page from its row', async () => {
    serve([mark(), mark({ id: 'ann-2', number: 2, body: 'Brüstung zu niedrig' })])
    render(view())
    openDetails()
    const rows = await screen.findAllByTestId('annotations-summary-row')
    expect(rows).toHaveLength(2)
    fireEvent.click(rows[1])
    expect(await screen.findByTestId('review-thread')).toHaveTextContent('Brüstung zu niedrig')
  })

  it('says when the marks could not be read, and reads them again', async () => {
    const calls = serve('error')
    render(view())
    openDetails()
    const failed = await screen.findByTestId('annotations-summary-error')
    const before = calls.annotations
    fireEvent.click(within(failed).getByRole('button', { name: /try again/i }))
    await waitFor(() => expect(calls.annotations).toBe(before + 1))
  })

  it('says where a mark of an earlier Fassung was set', async () => {
    serve([mark({ onCurrentRevision: false, revisionNumber: 2 })])
    render(view())
    openDetails()
    expect(await screen.findByTestId('annotations-summary-earlier')).toHaveTextContent('set on revision 2')
  })
})

describe('the phone reader', () => {
  it('has „Annotation" on the plan and no „Measure"', async () => {
    media(phone)
    serve([], { canMeasure: true })
    render(view({ onClose: () => {} }))
    fireEvent.click(await screen.findByTestId('inline-annotate'))
    expect(pressed('inline-annotate')).toBe('true')
    expect(screen.getByTestId('document-view').dataset.device).toBe('phone')
    expect(screen.queryByTestId('plan-tool-measure')).toBeNull()
  })

  it('closes the Details sheet for a mark from its row and reads the thread in the sheet below the page', async () => {
    media(phone)
    serve([mark(), mark({ id: 'ann-2', number: 2 })])
    render(view({ onClose: () => {} }))
    openDetails()
    expect(screen.getByTestId('document-details')).toHaveAttribute('data-shape', 'sheet')
    const rows = await screen.findAllByTestId('annotations-summary-row')
    fireEvent.click(rows[0])

    await waitFor(() => expect(screen.queryByTestId('document-details')).toBeNull())
    const sheet = await screen.findByTestId('review-card-sheet')
    expect(within(sheet).getByTestId('review-thread')).toHaveTextContent('Tür ohne Feuerwiderstandsklasse')
  })
})

describe('the row behind the view says what the marks say', () => {
  it('hands the listing the tally once the marks are read, as the server counts it', async () => {
    serve([
      mark({ id: 'ann-1', status: 'open', assigneeUserId: 'user_me' }),
      mark({ id: 'ann-2', number: 2, status: 'open' }),
      mark({ id: 'ann-3', number: 3, status: 'proposed', authorKind: 'agent' }),
      mark({ id: 'ann-4', number: 4, status: 'resolved' }),
    ])
    const onMarksChanged = vi.fn()
    render(view({ file: { ...mockFile, marks: { open: 5, proposed: 0, forYou: 0 } }, viewerUserId: 'user_me', onMarksChanged }))
    await waitFor(() => expect(onMarksChanged).toHaveBeenCalledWith('doc-1', { open: 2, proposed: 1, forYou: 1 }))
  })

  it('says nothing is live with null, as the listing does, and nothing at all when the row already says it', async () => {
    serve([mark({ status: 'resolved' })])
    const onMarksChanged = vi.fn()
    const { rerender } = render(view({ file: { ...mockFile, marks: { open: 5, proposed: 0, forYou: 0 } }, onMarksChanged }))
    await waitFor(() => expect(onMarksChanged).toHaveBeenCalledWith('doc-1', null))

    onMarksChanged.mockReset()
    rerender(view({ file: { ...mockFile, marks: null }, onMarksChanged }))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(onMarksChanged).not.toHaveBeenCalled()
  })

  it('never hands the next document the last one’s tally while its own list is on the way', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/annotations')) {
        if (url.includes('doc-2')) return new Promise<Response>(() => {})
        return json({ annotations: [mark()], canAnnotate: true })
      }
      if (url.endsWith('/preview')) return json({ url: 'https://example.test/plan.pdf', contentType: 'application/pdf' })
      return json({}, 404)
    })
    const onMarksChanged = vi.fn()
    const { rerender } = render(view({ file: { ...mockFile, marks: null }, onMarksChanged }))
    await waitFor(() => expect(onMarksChanged).toHaveBeenCalledWith('doc-1', { open: 1, proposed: 0, forYou: 0 }))

    rerender(view({ file: { ...mockFile, id: 'doc-2', marks: { open: 3, proposed: 0, forYou: 0 } }, onMarksChanged }))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(onMarksChanged.mock.calls.filter(([id]) => id === 'doc-2')).toEqual([])
  })
})
