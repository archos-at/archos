import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { FAKE_FRAME_WIDTH, fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { DocumentView } from './document-view'
import { mockFile } from './document-view.fixtures'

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
    expect(level).toHaveTextContent('125%')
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
    expect(screen.queryByTestId('plan-tool-armed')).toBeNull()

    fireEvent.click(annotate)
    expect(annotate).toHaveAttribute('aria-pressed', 'true')
    expect(annotate).toHaveClass('bg-primary', 'text-primary-foreground')
    expect(annotate).not.toHaveClass('bg-accent')
    const hint = await within(screen.getByTestId('pdf-floating-toolbar')).findByTestId('plan-tool-armed')
    expect(hint).toHaveAttribute('role', 'status')
    expect(hint).toHaveAttribute('data-tool', 'point')
    expect(hint).toHaveTextContent(/^(Click|Tap) the place\.$/)

    fireEvent.click(annotate)
    expect(annotate).toHaveAttribute('aria-pressed', 'false')
    expect(annotate).not.toHaveClass('bg-primary')
    await waitFor(() => expect(screen.queryByTestId('plan-tool-armed')).toBeNull())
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
