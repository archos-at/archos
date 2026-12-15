import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { FAKE_FRAME_WIDTH, fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { DocumentView } from './document-view'
import { mockFile } from './document-view.fixtures'
import { mark, serve } from './document-view-marks.fixtures'

const pdf = vi.hoisted((): FakePdfState => ({ fail: false, pages: [], destroyed: 0 }))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(pdf))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => new URLSearchParams('doc=doc-1'),
}))

let restoreLayout = () => {}
beforeEach(() => {
  pdf.fail = false
  pdf.pages = [{ items: [] }]
  restoreLayout = installLayoutObservers({ frameWidth: FAKE_FRAME_WIDTH, intersecting: true })
})
afterEach(() => {
  restoreLayout()
  vi.restoreAllMocks()
})

const view = () => <DocumentView placement="page" file={mockFile} projectId="proj-1" canManage />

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

describe('a right-click on an open file’s page', () => {
  it('with nothing in hand: the place first, what can be done there, then the file’s own actions as under ⋯', async () => {
    serve([], { canMeasure: true })
    render(view())
    fireEvent.contextMenu(await sheetOf(), { clientX: 200, clientY: 300 })
    const menu = await screen.findByTestId('review-sheet-menu')

    expect(within(menu).getByTestId('sheet-menu-heading')).toHaveTextContent('Page 1')
    expect(within(menu).getByRole('menuitem', { name: 'Annotate here' })).toBeInTheDocument()
    expect(within(menu).getByRole('menuitem', { name: 'Measure from here' })).toBeInTheDocument()
    expect(within(menu).getByRole('menuitem', { name: 'Copy link to this spot' })).toBeInTheDocument()
    expect(within(menu).getByRole('menuitem', { name: /^Download/ })).toBeInTheDocument()
    const shown = lines(menu)
    expect(shown.indexOf('Copy link to this spot')).toBeLessThan(shown.findIndex((line) => line.startsWith('Download')))
    expect(within(menu).getByRole('menuitem', { name: 'Annotate here' })).not.toHaveTextContent(/C$/)
  })

  it('on a pin: that annotation’s own entries, then the file’s', async () => {
    serve([mark({ canEdit: true, canDelete: true })])
    render(view())
    await sheetOf()
    const pin = document.querySelector('[data-annotation-id="ann-1"]')!
    fireEvent.contextMenu(pin, { clientX: 200, clientY: 300 })
    const menu = await screen.findByTestId('review-sheet-menu')

    expect(within(menu).getByTestId('sheet-menu-heading')).toHaveTextContent('Annotation 1')
    expect(within(menu).getByRole('menuitem', { name: 'Open' })).toBeInTheDocument()
    expect(within(menu).getByRole('menuitem', { name: 'Delete' })).toBeInTheDocument()
    expect(within(menu).getByRole('menuitem', { name: /^Download/ })).toBeInTheDocument()
  })

  it('with Messen in hand: Messen’s own steps, the one Escape does marked, and Escape in the menu leaves Messen in hand', async () => {
    serve([], { canMeasure: true })
    render(view())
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
    serve([])
    render(view())
    fireEvent.click(await screen.findByTestId('inline-annotate'))
    fireEvent.contextMenu(await sheetOf(), { clientX: 200, clientY: 300 })
    const menu = await screen.findByTestId('review-sheet-menu')

    expect(within(menu).getByTestId('sheet-menu-heading')).toHaveTextContent('Annotation')
    expect(within(menu).getByRole('menuitem', { name: /Cancel/ })).toHaveTextContent(/Esc$/)
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Annotate here' }))
    expect(await screen.findByTestId('review-draft')).toBeInTheDocument()
  })

  it('beside the pages: Einpassen, then the file’s own actions', async () => {
    serve([])
    render(view())
    await sheetOf()
    fireEvent.contextMenu(screen.getByTestId('pdf-scroll'), { clientX: 10, clientY: 10 })
    const menu = await screen.findByTestId('desk-menu')

    expect(lines(menu)[0]).toBe('Fit')
    expect(within(menu).getByRole('menuitem', { name: /^Download/ })).toBeInTheDocument()
  })
})
