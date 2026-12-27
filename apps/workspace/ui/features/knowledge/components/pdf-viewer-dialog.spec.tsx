import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import {
  FAKE_FRAME_WIDTH,
  fakePdfjsRuntime,
  fakeTextRun,
  type FakePdfState,
} from '@/test-utils/pdfjs-fake'
import { PdfViewerDialog } from './pdf-viewer-dialog'

const state = vi.hoisted((): FakePdfState => ({ fail: false, pages: [], destroyed: 0 }))

vi.mock('../lib/pdfjs-runtime', () => fakePdfjsRuntime(state))

const restoreObservers = { current: () => {} }

beforeEach(() => {
  state.pages = [{ items: [] }]
  restoreObservers.current = installLayoutObservers({ frameWidth: FAKE_FRAME_WIDTH })
})

afterEach(() => {
  restoreObservers.current()
})

describe('PdfViewerDialog', () => {
  it('keeps the page fragment on the link out to the browser viewer, in ⋯ as the file view has it', async () => {
    const user = userEvent.setup()
    render(
      <PdfViewerDialog
        open
        onOpenChange={() => {}}
        fileName="plan.pdf"
        src="https://example.test/plan.pdf"
        page={12}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Actions for “plan.pdf”' }))
    const link = await screen.findByRole('menuitem', { name: /Open in new tab/i })
    expect(link.getAttribute('href')).toBe('https://example.test/plan.pdf#page=12')
  })

  it('opens as the file view does: the name, ⋯ and close in one row, nothing else above the document', () => {
    render(
      <PdfViewerDialog
        open
        onOpenChange={() => {}}
        fileName="oib-rl-2.pdf"
        title="OIB-Richtlinie 2 — Ausgabe Mai 2023"
        src="https://example.test/oib.pdf"
      />,
    )
    const header = screen.getByTestId('pdf-viewer-header')
    expect(within(header).getByRole('heading', { name: 'OIB-Richtlinie 2 — Ausgabe Mai 2023' })).toBeInTheDocument()
    expect(within(header).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
      'Actions for “OIB-Richtlinie 2 — Ausgabe Mai 2023”',
      'Close',
    ])
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription('Original source document.')
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('passes the cited passage through so the viewer can mark it', async () => {
    state.pages = [{ items: [fakeTextRun('Die Frist betraegt vier Wochen', 700, 180)] }]
    render(
      <PdfViewerDialog
        open
        onOpenChange={() => {}}
        fileName="plan.pdf"
        src="https://example.test/plan.pdf"
        page={1}
        highlight="Die Frist betraegt vier Wochen"
        highlightColor="var(--source-law)"
      />,
    )
    const mark = await screen.findByTestId('passage-mark')
    expect(mark.style.getPropertyValue('--passage-tint')).toBe('var(--source-law)')
  })
})
