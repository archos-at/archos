import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PRODUCT_NAME } from '@/lib/brand'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { FAKE_FRAME_WIDTH, fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { HOVER_QUERY } from '../inline-mark-peek'
import { DocumentView } from './document-view'
import { mockFile, openDetails } from './document-view.fixtures'
import { json, mark, media, phone, serve } from './document-view-marks.fixtures'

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

const realMatchMedia = window.matchMedia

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

    expect(screen.queryByRole('button', { name: 'Open document' })).toBeNull()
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

  it('carries two words in the bar, and takes up rooms from Details, Messen pressed while it does', async () => {
    serve([], { canMeasure: true })
    render(view({ file: { ...mockFile, contentTypes: ['drawing', 'text'] } }))
    const bar = await screen.findByTestId('plan-tools')
    expect(within(bar).getAllByRole('button').map((tool) => tool.getAttribute('aria-label'))).toEqual(['Measure', 'Annotation'])

    openDetails()
    fireEvent.click(await screen.findByTestId('document-details-take-room'))
    expect(pressed('plan-tool-measure')).toBe('true')
    fireEvent.keyDown(screen.getByTestId('document-details-take-room'), { key: 'Escape' })
    expect(screen.queryByTestId('document-details')).toBeNull()
    expect(pressed('plan-tool-measure')).toBe('true')
    fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Escape' })
    expect(pressed('plan-tool-measure')).toBe('false')
  })

  it('offers no „Measure a room" on a PDF that holds no drawing, a contract say, though Messen is there', async () => {
    serve([], { canMeasure: true })
    render(view({ file: { ...mockFile, contentTypes: ['text'] } }))
    await screen.findByTestId('plan-tool-measure')
    openDetails()
    await screen.findByTestId('annotations-summary-empty')
    expect(screen.queryByTestId('document-details-take-room')).toBeNull()
  })

  it('offers „Measure a room" on a plan whose pages are not read yet, by its name', async () => {
    serve([], { canMeasure: true })
    render(view({ file: { ...mockFile, filename: 'Grundriss EG.pdf', contentTypes: null } }))
    await screen.findByTestId('plan-tool-measure')
    openDetails()
    expect(await screen.findByTestId('document-details-take-room')).toBeInTheDocument()
  })

  it('offers no „Measure a room" on an unread PDF whose name only ends in -plan, a schedule say', async () => {
    serve([], { canMeasure: true })
    render(view({ file: { ...mockFile, filename: 'Terminplan Bauabschnitt 2.pdf', contentTypes: null } }))
    await screen.findByTestId('plan-tool-measure')
    openDetails()
    await screen.findByTestId('annotations-summary-empty')
    expect(screen.queryByTestId('document-details-take-room')).toBeNull()
  })

  it.each([
    ['a DXF', 'Grundriss.dxf', 'application/dxf'],
    ['an office file', 'Baubeschreibung.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ])('carries the words of a PDF on %s, and measures on the pages it is shown as', async (_kind, filename, contentType) => {
    serve([], { canMeasure: true })
    nav.params = new URLSearchParams('doc=drawn-3')
    render(view({ file: { ...mockFile, id: 'drawn-3', filename, contentType } }))
    const bar = await screen.findByTestId('plan-tools')
    expect(within(bar).getAllByRole('button').map((tool) => tool.getAttribute('aria-label'))).toEqual(['Measure', 'Annotation'])

    const word = screen.getByTestId('plan-tool-measure')
    expect(word).not.toHaveAttribute('aria-disabled')
    fireEvent.click(word)
    expect(word).toHaveAttribute('aria-pressed', 'true')
  })

  it('carries the words of a PDF on a photo', async () => {
    serve([], { canMeasure: true })
    nav.params = new URLSearchParams('doc=img-2')
    render(view({ file: { ...mockFile, id: 'img-2', filename: 'Baustelle.jpg', contentType: 'image/jpeg' } }))
    const bar = await screen.findByTestId('plan-tools')
    expect(within(bar).getAllByRole('button').map((tool) => tool.getAttribute('aria-label'))).toEqual(['Measure', 'Annotation'])
  })

  it('closes the Details sheet first on Escape when it covers the plan, though the plan has the focus', async () => {
    serve([], { canMeasure: true })
    render(view({ placement: 'beside' }))
    fireEvent.click(await screen.findByTestId('plan-tool-measure'))
    openDetails()
    const well = screen.getByTestId('file-preview-well')
    well.focus()

    fireEvent.keyDown(well, { key: 'Escape' })
    expect(screen.queryByTestId('document-details')).toBeNull()
    expect(pressed('plan-tool-measure')).toBe('true')
    fireEvent.keyDown(well, { key: 'Escape' })
    expect(pressed('plan-tool-measure')).toBe('false')
  })

  it('lays the tool down first on Escape when Details stand beside the plan, and closes them last', async () => {
    serve([], { canMeasure: true })
    render(view())
    fireEvent.click(await screen.findByTestId('plan-tool-measure'))
    openDetails()
    const well = screen.getByTestId('file-preview-well')
    well.focus()

    fireEvent.keyDown(well, { key: 'Escape' })
    expect(pressed('plan-tool-measure')).toBe('false')
    expect(screen.getByTestId('document-details')).toHaveAttribute('data-shape', 'side')
    fireEvent.keyDown(well, { key: 'Escape' })
    expect(screen.queryByTestId('document-details')).toBeNull()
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

  it('offers a reader who may not set marks Messen, which keeps nothing, and no Anmerkung', async () => {
    serve([], { canAnnotate: false, canMeasure: true })
    render(view())
    fireEvent.click(await screen.findByTestId('plan-tool-measure'))
    expect(pressed('plan-tool-measure')).toBe('true')
    expect(screen.queryByTestId('inline-annotate')).toBeNull()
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

  it.each([
    ['Escape', () => fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Escape' })],
    ['its ×', () => fireEvent.click(within(screen.getByTestId('review-thread')).getByRole('button', { name: 'Close' }))],
  ])('lands again when the identical link comes twice, the card closed with %s in between', async (_, close) => {
    const linked = 'doc=doc-1&review=1&mark=ann-2&back=%2Fapp%2Fprojects%2Fproj-1%2Fopen'
    serve([mark(), mark({ id: 'ann-2', number: 2, body: 'Brüstung zu niedrig' })])
    nav.params = new URLSearchParams(linked)
    nav.replace.mockImplementation((href) => {
      nav.params = new URLSearchParams(href.split('?')[1] ?? '')
    })
    const { rerender } = render(view())
    expect(await screen.findByTestId('review-thread')).toHaveTextContent('Brüstung zu niedrig')

    close()
    await waitFor(() => expect(screen.queryByTestId('review-thread')).toBeNull())
    expect(nav.replace.mock.lastCall?.[0]).toBe('/app/projects/proj-1/files?doc=doc-1&review=1&back=%2Fapp%2Fprojects%2Fproj-1%2Fopen')
    rerender(view())

    nav.params = new URLSearchParams(linked)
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

  it('says with no marks yet who they are for: colleagues and the agent, never „for yourself"', async () => {
    serve([])
    render(view())
    openDetails()
    expect(await screen.findByTestId('annotations-summary-empty')).toHaveTextContent(
      `Put annotations right on pages and areas – with colleagues or with ${PRODUCT_NAME}.`,
    )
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

  it('opens without React warning of two children under one key', async () => {
    const warned = vi.spyOn(console, 'error').mockImplementation(() => {})
    serve([mark()])
    render(view())
    openDetails()
    await screen.findAllByTestId('annotations-summary-row')
    expect(warned.mock.calls.filter(([message]) => String(message).includes('same key'))).toEqual([])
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
    expect(screen.getByTestId('document-view')).toContainElement(sheet)
  })
})

describe('beside the conversation', () => {
  it('opens the thread in a sheet inside the view, never over the conversation, and its × closes it', async () => {
    serve([mark()])
    render(view({ placement: 'beside' }))
    fireEvent.click(await screen.findByTestId('review-pin'))

    const sheet = await screen.findByTestId('review-card-sheet')
    expect(screen.getByTestId('file-preview-well')).toContainElement(sheet)
    expect(within(sheet).getByTestId('review-thread')).toHaveTextContent('Tür ohne Feuerwiderstandsklasse')
    fireEvent.click(screen.getByTestId('review-card-sheet-close'))
    expect(screen.queryByTestId('review-card-sheet')).toBeNull()
  })

  it('shows one sheet at a time: a pin pressed under the Details sheet closes it for the thread', async () => {
    serve([mark()])
    render(view({ placement: 'beside' }))
    const pin = await screen.findByTestId('review-pin')
    openDetails()
    expect(screen.getByTestId('document-details')).toHaveAttribute('data-shape', 'sheet')

    fireEvent.click(pin)
    await waitFor(() => expect(screen.queryByTestId('document-details')).toBeNull())
    expect(within(await screen.findByTestId('review-card-sheet')).getByTestId('review-thread')).toBeInTheDocument()
  })

  it('hides the thread while the Details sheet covers it, and shows it again with the words being written when Details close', async () => {
    serve([mark()])
    render(view({ placement: 'beside' }))
    fireEvent.click(await screen.findByTestId('review-pin'))
    const sheet = await screen.findByTestId('review-card-sheet')
    const user = userEvent.setup()
    await user.type(within(sheet).getAllByRole('textbox')[0], 'Brüstung prüfen')

    openDetails()
    expect(screen.getByTestId('document-details')).toHaveAttribute('data-shape', 'sheet')
    expect(screen.getByTestId('review-card-sheet')).not.toBeVisible()

    fireEvent.click(screen.getByTestId('document-details-close'))
    expect(screen.queryByTestId('document-details')).toBeNull()
    expect(screen.getByTestId('review-card-sheet')).toBeVisible()
    expect(within(screen.getByTestId('review-card-sheet')).getAllByRole('textbox')[0]).toHaveTextContent('Brüstung prüfen')
  })

  it('shows the hidden thread again when its pin is pressed under Details, rather than closing it, and a key takes the focus into it', async () => {
    serve([mark()])
    render(view({ placement: 'beside' }))
    const pin = await screen.findByTestId('review-pin')
    fireEvent.click(pin)
    await screen.findByTestId('review-card-sheet')
    expect(pin).toHaveAttribute('aria-expanded', 'true')
    openDetails()
    expect(pin).toHaveAttribute('aria-expanded', 'false')

    pin.focus()
    fireEvent.keyDown(pin, { key: 'Enter' })
    fireEvent.click(pin)
    expect(screen.queryByTestId('document-details')).toBeNull()
    const thread = within(screen.getByTestId('review-card-sheet')).getByTestId('review-thread')
    expect(thread).toBeVisible()
    await waitFor(() => expect(thread).toHaveFocus())
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(thread).toHaveFocus()
  })

  it('leaves the focus where it was when a key pressed outside the view came before the mark opened', async () => {
    serve([mark()])
    render(
      <>
        <button type="button">Elsewhere</button>
        {view({ placement: 'beside' })}
      </>
    )
    const pin = await screen.findByTestId('review-pin')
    const elsewhere = screen.getByRole('button', { name: 'Elsewhere' })
    elsewhere.focus()
    fireEvent.keyDown(elsewhere, { key: 'Tab' })
    fireEvent.click(pin)

    const sheet = await screen.findByTestId('review-card-sheet')
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(within(sheet).getByTestId('review-thread')).not.toHaveFocus()
  })

  it('takes the focus into the card when a key opened it, and hands it back to the pin when it closes', async () => {
    serve([mark()])
    render(view({ placement: 'beside' }))
    const pin = await screen.findByTestId('review-pin')
    pin.focus()
    fireEvent.keyDown(pin, { key: 'Enter' })
    fireEvent.click(pin)

    const sheet = await screen.findByTestId('review-card-sheet')
    await waitFor(() => expect(within(sheet).getByTestId('review-thread')).toHaveFocus())
    fireEvent.keyDown(within(sheet).getByTestId('review-thread'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('review-card-sheet')).toBeNull())
    expect(screen.getByTestId('review-pin')).toHaveFocus()
  })

  it('leaves the focus where the pointer put it when a click opened the card', async () => {
    serve([mark()])
    render(view({ placement: 'beside' }))
    const pin = await screen.findByTestId('review-pin')
    fireEvent.pointerDown(pin)
    fireEvent.click(pin)

    const sheet = await screen.findByTestId('review-card-sheet')
    expect(within(sheet).getByTestId('review-thread')).not.toHaveFocus()
  })

  it('offers „Open in new tab" in ⋯, to the document on its page, and the Protokoll of its Anmerkungen', async () => {
    const opened = vi.spyOn(window, 'open').mockImplementation(() => null)
    serve([mark()])
    render(view({ placement: 'beside', file: { ...mockFile, folderId: 'fold-1' } }))
    await screen.findByTestId('review-pin')
    const user = userEvent.setup()
    await user.click(screen.getByTestId('document-actions-trigger'))

    expect(await screen.findByTestId('review-export')).toBeInTheDocument()
    await user.click(screen.getByRole('menuitem', { name: /open in new tab/i }))
    expect(opened).toHaveBeenCalledWith(expect.stringMatching(/\/app\/projects\/proj-1\/files\?folder=fold-1&doc=doc-1$/), '_blank', 'noopener')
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

describe('the pins on the plan', () => {
  it('stand off the linework, and one that would cover its neighbour’s point steps aside on a short leader', async () => {
    serve([mark(), mark({ id: 'ann-2', number: 2, x: 0.25 + 10 / FAKE_FRAME_WIDTH })])
    render(view())

    await waitFor(() => expect(screen.getAllByTestId('plan-tag-leader')).toHaveLength(1))
    const [first, second] = screen.getAllByTestId('review-pin')
    expect(first).toHaveAttribute('data-led')
    expect(second).not.toHaveAttribute('data-led')
    for (const pin of [first, second]) expect(pin).toHaveClass('ring-1', 'shadow-sm')
  })
})
