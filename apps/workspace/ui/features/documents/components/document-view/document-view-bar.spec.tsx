import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { FAKE_FRAME_WIDTH, fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { DocumentView } from './document-view'
import { mockFile } from './document-view.fixtures'
import { mark, media, phone, serve as serveMarks } from './document-view-marks.fixtures'

const pdf = vi.hoisted((): FakePdfState => ({ fail: false, pages: [], destroyed: 0 }))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(pdf))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => new URLSearchParams('doc=doc-1'),
}))

const json = (body: unknown, status = 200): Response => ({ ok: status < 400, status, json: async () => body }) as Response

function serve({ writes = true }: { writes?: boolean } = {}) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.endsWith('/annotations')) return json({ annotations: [], canAnnotate: writes, canMeasure: writes })
    if (url.endsWith('/preview')) return json({ url: 'https://example.test/plan.pdf', contentType: 'application/pdf' })
    return json({}, 404)
  })
}

let restoreLayout = () => {}
const matchMediaBefore = window.matchMedia
const touch = () => media((query) => query === '(pointer: coarse)')
beforeEach(() => {
  pdf.fail = false
  pdf.pages = [{ items: [] }]
  restoreLayout = installLayoutObservers({ frameWidth: FAKE_FRAME_WIDTH, frameHeight: 1000, intersecting: true })
  serve()
})
afterEach(() => {
  window.matchMedia = matchMediaBefore
  restoreLayout()
  vi.restoreAllMocks()
})

const view = () => <DocumentView placement="page" file={mockFile} projectId="proj-1" />

describe('the bar of the one view (the default screen)', () => {
  it('on a one-page plan with a mouse stands the words in a rail at the right edge and the zoom steps alone at the foot: no page turning, fit or search', async () => {
    render(view())
    const rail = await screen.findByTestId('plan-rail')
    await within(rail).findByTestId('inline-annotate')
    expect(within(rail).getByTestId('plan-tool-measure')).toBeInTheDocument()
    expect(within(rail).getByTestId('plan-tools')).toHaveAttribute('data-orientation', 'vertical')
    expect(rail).toHaveClass('absolute', 'right-5', 'items-center')
    const bar = screen.getByTestId('pdf-floating-toolbar')
    expect(within(bar).queryByTestId('inline-annotate')).toBeNull()
    expect(screen.queryByTestId('pdf-plan-words')).toBeNull()
    const place = screen.getByTestId('pdf-plan-place')
    expect(within(place).getByRole('button', { name: 'Zoom out' })).toBeEnabled()
    expect(within(place).getByRole('button', { name: 'Zoom in' })).toBeEnabled()
    expect(within(bar).queryByTestId('pdf-page-input')).toBeNull()
    expect(within(bar).queryByRole('button', { name: 'Next page' })).toBeNull()
    expect(within(bar).queryByRole('button', { name: 'Fit whole page' })).toBeNull()
    expect(within(bar).queryByRole('button', { name: 'Find in document' })).toBeNull()
    expect(within(bar).queryByTestId('pdf-fit-again')).toBeNull()
  })

  it('on touch carries the words in the rail and no zoom steps, since a pinch zooms', async () => {
    touch()
    render(view())
    await within(await screen.findByTestId('plan-rail')).findByTestId('inline-annotate')
    expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Zoom out' })).toBeNull()
    expect(screen.queryByTestId('pdf-plan-place')).toBeNull()
  })

  it('steps the zoom with + and −, with the press that fits again standing between them', async () => {
    render(view())
    const zoomIn = await screen.findByRole('button', { name: 'Zoom in' })
    fireEvent.click(zoomIn)
    const level = await screen.findByTestId('pdf-fit-again')
    expect(level).toHaveTextContent('Fit125%')
    const order = Array.from(screen.getByTestId('pdf-plan-place').querySelectorAll('button')).map(
      (button) => button.getAttribute('aria-label') ?? button.textContent,
    )
    expect(order).toEqual(['Zoom out', 'Zoom 125%, fit again', 'Zoom in'])
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }))
    await waitFor(() => expect(screen.queryByTestId('pdf-fit-again')).toBeNull())
  })

  it('gives a reader without write access on a text PDF the zoom steps alone, and on touch no zoom steps', async () => {
    serve({ writes: false })
    const textPdf = <DocumentView placement="page" file={{ ...mockFile, contentTypes: ['text'] }} projectId="proj-1" />
    const asked = () => vi.mocked(globalThis.fetch).mock.calls.some(([input]) => String(input instanceof Request ? input.url : input).endsWith('/annotations'))
    const pointer = render(textPdf)
    await waitFor(() => expect(asked()).toBe(true))
    const place = await screen.findByTestId('pdf-plan-place')
    expect(within(place).getByRole('button', { name: 'Zoom in' })).toBeInTheDocument()
    expect(screen.queryByTestId('pdf-plan-words')).toBeNull()
    pointer.unmount()

    touch()
    render(textPdf)
    await screen.findByTestId('plan-tool-ask')
    expect(screen.queryByTestId('pdf-plan-place')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull()
  })

  it('names the keys the bar no longer shows on the page itself', async () => {
    render(view())
    const scroll = await screen.findByTestId('pdf-scroll')
    expect(scroll.getAttribute('aria-keyshortcuts')?.split(' ')).toEqual(expect.arrayContaining(['Plus', '-', 'Control+F', 'Meta+F']))
  })

  it('turns pages only on a set of pages', async () => {
    pdf.pages = [{ items: [] }, { items: [] }]
    render(view())
    const bar = await screen.findByTestId('pdf-floating-toolbar')
    expect(await within(bar).findByTestId('pdf-page-input')).toHaveValue('1')
    expect(within(bar).getByRole('button', { name: 'Next page' })).toBeEnabled()
  })

  it('shows the zoom once the plan is zoomed, and a press on it fits the plan again', async () => {
    render(view())
    const scroll = await screen.findByTestId('pdf-scroll')
    await screen.findByTestId('inline-annotate')
    fireEvent.keyDown(scroll, { key: '+' })
    const level = await screen.findByTestId('pdf-fit-again')
    expect(level).toHaveTextContent('Fit125%')
    expect(within(level).getByTestId('pdf-fit-percent')).toHaveClass('text-muted-foreground')
    fireEvent.click(level)
    await waitFor(() => expect(screen.queryByTestId('pdf-fit-again')).toBeNull())
  })

  it('stands the zoom alone at the foot, in the one place it has at every width', async () => {
    render(view())
    const scroll = await screen.findByTestId('pdf-scroll')
    await screen.findByTestId('inline-annotate')
    fireEvent.keyDown(scroll, { key: '+' })
    const level = await screen.findByTestId('pdf-fit-again')

    const bar = screen.getByTestId('pdf-floating-toolbar')
    expect(within(screen.getByTestId('pdf-plan-place')).getByTestId('pdf-fit-again')).toBe(level)
    expect(bar).toHaveClass('flex-col-reverse')
    expect(bar.className).not.toMatch(/(^|\s)@[\w-[\]]+:/)
    expect(within(screen.getByTestId('plan-rail')).queryByTestId('pdf-fit-again')).toBeNull()
  })

  it('fills an armed „Annotate“ dark, tells a screen reader in one sentence what it wants next, and takes both back when pressed again', async () => {
    render(view())
    const annotate = await screen.findByTestId('inline-annotate')
    const hint = screen.getByTestId('plan-tool-armed')
    expect(hint).toBeEmptyDOMElement()
    expect(hint).toHaveClass('sr-only')

    fireEvent.click(annotate)
    expect(annotate).toHaveAttribute('aria-pressed', 'true')
    expect(annotate).toHaveClass('bg-primary', 'text-primary-foreground')
    expect(annotate).not.toHaveClass('bg-accent')
    await waitFor(() => expect(hint).toHaveTextContent(/^(Click|Tap) the place\.$/))
    expect(hint).toHaveAttribute('role', 'status')
    expect(hint).toHaveAttribute('data-tool', 'point')

    fireEvent.click(annotate)
    expect(annotate).toHaveAttribute('aria-pressed', 'false')
    expect(annotate).not.toHaveClass('bg-primary')
    await waitFor(() => expect(hint).toBeEmptyDOMElement())
    expect(screen.getByTestId('plan-tool-armed')).toBe(hint)
  })

  it('puts the taken tool’s own „?“ beside its word, and none while no tool is in hand', async () => {
    render(view())
    const annotate = await screen.findByTestId('inline-annotate')
    expect(screen.queryByTestId('annotate-help')).toBeNull()
    expect(screen.queryByTestId('measure-help')).toBeNull()

    fireEvent.click(annotate)
    const help = await screen.findByTestId('annotate-help')
    expect(annotate.nextElementSibling).toContainElement(help)
    expect(annotate.nextElementSibling).toHaveClass('absolute', 'right-full')
    expect(screen.queryByTestId('measure-help')).toBeNull()

    fireEvent.click(screen.getByTestId('plan-tool-measure'))
    expect(screen.getByTestId('plan-tool-measure').nextElementSibling).toContainElement(await screen.findByTestId('measure-help'))
    expect(screen.queryByTestId('annotate-help')).toBeNull()
  })

  it('keeps the line a screen reader listens to in place while tools are taken and laid down, and changes only its words', async () => {
    render(view())
    const annotate = await screen.findByTestId('inline-annotate')
    const region = screen.getByTestId('plan-tool-armed')
    expect(region).toHaveAttribute('role', 'status')

    fireEvent.click(annotate)
    await waitFor(() => expect(region).not.toBeEmptyDOMElement())
    fireEvent.click(screen.getByTestId('plan-tool-measure'))
    await waitFor(() => expect(region).toHaveTextContent(/^(Click the first point, or drag a rectangle|Tap the first point)\.$/))

    expect(screen.getByTestId('plan-tool-armed')).toBe(region)
  })

  it('on a page with no scale measures on the sheet when Messen is taken, and still offers to set the scale', async () => {
    serveMarks([], { canMeasure: true, canCalibrate: true, scaled: false })
    render(view())
    fireEvent.click(await screen.findByTestId('plan-tool-measure'))

    const hint = screen.getByTestId('plan-tool-armed')
    await waitFor(() => expect(hint).toHaveAttribute('data-tool', 'sheet'))
    expect(hint).toHaveTextContent(/^No scale: you measure on the sheet in millimetres\. (Click the first point, or drag a rectangle|Tap the first point)\.$/)
    await waitFor(() => expect(screen.getByTestId('scale-button')).toHaveTextContent('Check the scale'))
  })

  it('measures on the sheet for a reader who may not set a scale, too', async () => {
    serveMarks([], { canMeasure: true, canCalibrate: false, scaled: false })
    render(view())
    fireEvent.click(await screen.findByTestId('plan-tool-measure'))

    const hint = screen.getByTestId('plan-tool-armed')
    await waitFor(() => expect(hint).toHaveAttribute('data-tool', 'sheet'))
  })

  it('finds in the document from ⋯, not from the bar', async () => {
    const user = userEvent.setup()
    render(view())
    await screen.findByTestId('inline-annotate')
    expect(screen.queryByTestId('pdf-search-bar')).toBeNull()
    await user.click(screen.getByTestId('document-actions-trigger'))
    await user.click(await screen.findByRole('menuitem', { name: 'Find in document' }))
    const search = within(await screen.findByTestId('pdf-search-bar')).getByRole('searchbox')
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    await new Promise((settle) => setTimeout(settle, 20))
    expect(search).toHaveFocus()
  })

  it('does not reopen a closed search when the person comes back to the document from another', async () => {
    const user = userEvent.setup()
    const { rerender } = render(view())
    await screen.findByTestId('inline-annotate')
    await user.click(screen.getByTestId('document-actions-trigger'))
    await user.click(await screen.findByRole('menuitem', { name: 'Find in document' }))
    await user.click(within(await screen.findByTestId('pdf-search-bar')).getByRole('button', { name: 'Close search' }))
    await waitFor(() => expect(screen.queryByTestId('pdf-search-bar')).toBeNull())

    rerender(<DocumentView placement="page" file={{ ...mockFile, id: 'doc-2', filename: 'schnitt.pdf' }} projectId="proj-1" />)
    await screen.findByTestId('pdf-scroll')
    rerender(view())
    await screen.findByTestId('inline-annotate')
    await new Promise((settle) => setTimeout(settle, 20))
    expect(screen.queryByTestId('pdf-search-bar')).toBeNull()
  })
})

const managed = () => <DocumentView placement="page" file={mockFile} projectId="proj-1" canManage />

const sheetOf = async () => {
  const sheet = (await screen.findByTestId('review-layer-1')).parentElement!.parentElement!
  vi.spyOn(sheet, 'getBoundingClientRect').mockReturnValue({
    left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0, toJSON: () => ({}),
  } as DOMRect)
  return sheet
}

const lines = (menu: HTMLElement): string[] =>
  Array.from(menu.querySelectorAll('[data-slot="dropdown-menu-label"], [role="menuitem"], [role="separator"]')).map((node) =>
    node.getAttribute('role') === 'separator' ? '|' : (node.textContent ?? '').trim()
  )

const fileOf = async (menu: HTMLElement): Promise<HTMLElement> => {
  const trigger = within(menu).getByRole('menuitem', { name: 'File' })
  trigger.focus()
  fireEvent.keyDown(trigger, { key: 'ArrowRight' })
  return screen.findByRole('menu', { name: 'File' })
}

describe('a right-click on an open file’s page', () => {
  it('with nothing in hand: the place first, what can be done there, then the file’s own actions as under ⋯, one step down under „File“', async () => {
    serveMarks([], { canMeasure: true })
    render(managed())
    fireEvent.contextMenu(await sheetOf(), { clientX: 200, clientY: 300 })
    const menu = await screen.findByTestId('review-sheet-menu')

    expect(within(menu).getByTestId('sheet-menu-heading')).toHaveTextContent('Page 1')
    expect(within(menu).getByRole('menuitem', { name: 'Annotate here' })).toBeInTheDocument()
    expect(within(menu).getByRole('menuitem', { name: 'Measure from here' })).toBeInTheDocument()
    expect(within(menu).getByRole('menuitem', { name: 'Copy link to this spot' })).toBeInTheDocument()
    expect(within(menu).getByRole('menuitem', { name: 'Annotate here' })).not.toHaveTextContent(/C$/)
    expect(lines(menu).slice(-3)).toEqual(['Copy link to this spot', '|', 'File'])
    expect(within(menu).queryByRole('menuitem', { name: /^Download/ })).toBeNull()
    expect(within(await fileOf(menu)).getByRole('menuitem', { name: /^Download/ })).toBeInTheDocument()
  })

  it('on a phone offers no „Measure from here“, as the rail offers no Messen there', async () => {
    media(phone)
    serveMarks([], { canMeasure: true })
    render(managed())
    fireEvent.contextMenu(await sheetOf(), { clientX: 200, clientY: 300 })
    const menu = await screen.findByTestId('review-sheet-menu')

    expect(within(menu).getByRole('menuitem', { name: 'Annotate here' })).toBeInTheDocument()
    expect(within(menu).queryByRole('menuitem', { name: 'Measure from here' })).toBeNull()
  })

  it('on a pin: that annotation’s own entries, its one Delete, then the file’s under „File“', async () => {
    serveMarks([mark({ canEdit: true, canDelete: true })])
    render(managed())
    await sheetOf()
    const pin = document.querySelector('[data-annotation-id="ann-1"]')!
    fireEvent.pointerEnter(screen.getByTestId('review-pin'))
    expect(await screen.findByTestId('review-pin-tip')).toBeInTheDocument()
    fireEvent.contextMenu(pin, { clientX: 200, clientY: 300 })
    const menu = await screen.findByTestId('review-sheet-menu')
    expect(screen.queryByTestId('review-pin-tip')).toBeNull()

    expect(within(menu).getByTestId('sheet-menu-heading')).toHaveTextContent('Annotation 1')
    expect(within(menu).getByRole('menuitem', { name: 'Open' })).toBeInTheDocument()
    expect(within(menu).getAllByRole('menuitem', { name: /^Delete/ })).toHaveLength(1)
    expect(lines(menu).at(-1)).toBe('File')

    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Delete' }))
    expect(await screen.findByRole('dialog')).toHaveTextContent(/1/)
  })

  it('with Messen in hand: Messen’s own steps, the one Escape does marked, and Escape in the menu leaves Messen in hand', async () => {
    serveMarks([], { canMeasure: true })
    render(managed())
    fireEvent.click(await screen.findByTestId('plan-tool-measure'))
    fireEvent.contextMenu(await sheetOf(), { clientX: 200, clientY: 300 })
    const menu = await screen.findByTestId('review-sheet-menu')

    expect(within(menu).getByTestId('sheet-menu-heading')).toHaveTextContent('Measure')
    expect(within(menu).getByRole('menuitem', { name: /Stop measuring/ })).toHaveTextContent(/Esc$/)
    expect(within(menu).queryByRole('menuitem', { name: 'Annotate here' })).toBeNull()

    await act(async () => {
      await userEvent.keyboard('{Escape}')
    })
    await waitFor(() => expect(screen.queryByTestId('review-sheet-menu')).toBeNull())
    expect(screen.getByTestId('plan-tool-measure')).toHaveAttribute('aria-pressed', 'true')

    fireEvent.contextMenu(await sheetOf(), { clientX: 200, clientY: 300 })
    await userEvent.click(await screen.findByRole('menuitem', { name: /Stop measuring/ }))
    await waitFor(() => expect(screen.getByTestId('plan-tool-measure')).toHaveAttribute('aria-pressed', 'false'))
  })

  it('with Anmerkung in hand: annotates here or puts it down', async () => {
    serveMarks([])
    render(managed())
    fireEvent.click(await screen.findByTestId('inline-annotate'))
    fireEvent.contextMenu(await sheetOf(), { clientX: 200, clientY: 300 })
    const menu = await screen.findByTestId('review-sheet-menu')

    expect(within(menu).getByTestId('sheet-menu-heading')).toHaveTextContent('Annotation')
    expect(within(menu).getByRole('menuitem', { name: /Cancel/ })).toHaveTextContent(/Esc$/)
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Annotate here' }))
    expect(await screen.findByTestId('review-draft')).toBeInTheDocument()
  })

  it('beside the pages: Einpassen, then the file’s own actions', async () => {
    serveMarks([])
    render(managed())
    await sheetOf()
    fireEvent.contextMenu(screen.getByTestId('pdf-scroll'), { clientX: 10, clientY: 10 })
    const menu = await screen.findByTestId('desk-menu')

    expect(lines(menu)).toEqual(['Fit', '|', 'File'])
    expect(within(await fileOf(menu)).getByRole('menuitem', { name: /^Download/ })).toBeInTheDocument()
  })
})
