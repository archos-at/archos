import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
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
  it('keeps the page fragment on the link out to the browser viewer', () => {
    render(
      <PdfViewerDialog
        open
        onOpenChange={() => {}}
        fileName="plan.pdf"
        src="https://example.test/plan.pdf"
        page={12}
      />,
    )
    const link = screen.getByRole('link', { name: /Open in new tab/i })
    expect(link.getAttribute('href')).toBe('https://example.test/plan.pdf#page=12')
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
