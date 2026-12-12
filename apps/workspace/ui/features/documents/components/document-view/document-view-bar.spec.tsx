import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { FAKE_FRAME_WIDTH, fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { DocumentView } from './document-view'
import { mockFile } from './document-view.fixtures'
import { serve as serveMarks } from './document-view-marks.fixtures'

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
beforeEach(() => {
  pdf.fail = false
  pdf.pages = [{ items: [] }]
  restoreLayout = installLayoutObservers({ frameWidth: FAKE_FRAME_WIDTH, frameHeight: 1000, intersecting: true })
  serve()
})
afterEach(() => {
  restoreLayout()
  vi.restoreAllMocks()
})

const view = () => <DocumentView placement="page" file={mockFile} projectId="proj-1" />

describe('the bar of the one view (the default screen)', () => {
  it('on a one-page plan carries the words alone: no page turning, zoom steps, fit or search', async () => {
    render(view())
    const bar = await screen.findByTestId('pdf-floating-toolbar')
    await within(bar).findByTestId('inline-annotate')
    expect(within(bar).getByTestId('plan-tool-measure')).toBeInTheDocument()
    expect(within(bar).queryByTestId('pdf-page-input')).toBeNull()
    expect(within(bar).queryByRole('button', { name: 'Next page' })).toBeNull()
    expect(within(bar).queryByRole('button', { name: 'Zoom in' })).toBeNull()
    expect(within(bar).queryByRole('button', { name: 'Zoom out' })).toBeNull()
    expect(within(bar).queryByRole('button', { name: 'Fit whole page' })).toBeNull()
    expect(within(bar).queryByRole('button', { name: 'Find in document' })).toBeNull()
    expect(within(bar).queryByRole('button', { name: /^Zoom \d+%/ })).toBeNull()
  })

  it('draws no bar for a reader without write access on a text PDF: nothing to put in it', async () => {
    serve({ writes: false })
    render(<DocumentView placement="page" file={{ ...mockFile, contentTypes: ['text'] }} projectId="proj-1" />)
    await screen.findByTestId('pdf-scroll')
    const asked = () => vi.mocked(globalThis.fetch).mock.calls.some(([input]) => String(input instanceof Request ? input.url : input).endsWith('/annotations'))
    await waitFor(() => expect(asked()).toBe(true))
    await new Promise((settle) => setTimeout(settle, 20))
    expect(screen.queryByTestId('pdf-floating-toolbar')).toBeNull()
    expect(screen.queryByTestId('pdf-plan-words')).toBeNull()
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

  it('stands the zoom over the words, in the one place it has at every width', async () => {
    render(view())
    const scroll = await screen.findByTestId('pdf-scroll')
    await screen.findByTestId('inline-annotate')
    fireEvent.keyDown(scroll, { key: '+' })
    const level = await screen.findByTestId('pdf-fit-again')

    const bar = screen.getByTestId('pdf-floating-toolbar')
    expect(within(screen.getByTestId('pdf-plan-place')).getByTestId('pdf-fit-again')).toBe(level)
    expect(bar).toHaveClass('flex-col-reverse')
    expect(bar.className).not.toMatch(/(^|\s)@[\w-[\]]+:/)
    expect(within(screen.getByTestId('pdf-plan-words')).queryByTestId('pdf-fit-again')).toBeNull()
  })

  it('fills an armed „Annotate“ dark, says in one line what it wants next, and takes both back when pressed again', async () => {
    render(view())
    const annotate = await screen.findByTestId('inline-annotate')
    const hint = within(screen.getByTestId('pdf-floating-toolbar')).getByTestId('plan-tool-armed')
    expect(hint).toBeEmptyDOMElement()
    expect(hint).toHaveClass('empty:sr-only')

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

  it('keeps the line a screen reader listens to in place while tools are taken and laid down, and changes only its words', async () => {
    render(view())
    const annotate = await screen.findByTestId('inline-annotate')
    const region = within(screen.getByTestId('pdf-floating-toolbar')).getByTestId('plan-tool-armed')
    expect(region).toHaveAttribute('role', 'status')

    fireEvent.click(annotate)
    await waitFor(() => expect(region).not.toBeEmptyDOMElement())
    fireEvent.click(screen.getByTestId('plan-tool-measure'))
    await waitFor(() => expect(region).toHaveTextContent(/^(Click|Tap) the first point\.$/))

    expect(screen.getByTestId('plan-tool-armed')).toBe(region)
  })

  it('on a page with no scale says so when Messen is taken, and where to set it, rather than asking for a point a click would not set', async () => {
    serveMarks([], { canMeasure: true, canCalibrate: true, scaled: false })
    render(view())
    fireEvent.click(await screen.findByTestId('plan-tool-measure'))

    const hint = within(screen.getByTestId('pdf-floating-toolbar')).getByTestId('plan-tool-armed')
    await waitFor(() => expect(hint).toHaveAttribute('data-tool', 'setScale'))
    expect(hint).toHaveTextContent('No scale found: set it from a known length under “Check the scale”.')
    await waitFor(() => expect(screen.getByTestId('scale-button')).toHaveTextContent('Check the scale'))
  })

  it('tells a reader who may not set a scale that the page has none, and who sets it', async () => {
    serveMarks([], { canMeasure: true, canCalibrate: false, scaled: false })
    render(view())
    fireEvent.click(await screen.findByTestId('plan-tool-measure'))

    const hint = within(screen.getByTestId('pdf-floating-toolbar')).getByTestId('plan-tool-armed')
    await waitFor(() => expect(hint).toHaveAttribute('data-tool', 'noScale'))
    expect(hint).toHaveTextContent('No scale found. It is set by whoever may edit files in this project.')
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
