import { beforeAll, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { FAKE_FRAME_WIDTH, fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'

import { FilePreviewDialog } from './file-preview-dialog'
import { DocumentView } from './document-view'

beforeAll(() => DocumentView.prefetch())

const pdf = vi.hoisted((): FakePdfState => ({ fail: false, pages: [{ items: [] }], destroyed: 0 }))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(pdf))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => new URLSearchParams(),
}))

const FILE = {
  id: 'doc-1',
  filename: 'plan.pdf',
  displayName: null,
  fileSize: 1_048_576,
  contentType: 'application/pdf',
  status: 'completed',
  folderId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  errorMessage: null,
  summary: null,
  pageCount: null,
  chunkCount: null,
  contentTypes: null,
  tags: null,
  topics: null,
  capture: null,
}

function Harness() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open plan.pdf
      </button>
      <button type="button">Somewhere else</button>
      <FilePreviewDialog file={open ? FILE : null} onClose={() => setOpen(false)} />
    </>
  )
}

describe('FilePreviewDialog focus handling', () => {
  it('returns focus to the control that opened it when Escape closes it', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    const opener = screen.getByRole('button', { name: 'Open plan.pdf' })
    await user.click(opener)
    await screen.findByRole('dialog')

    await user.keyboard('{Escape}')

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(opener).toHaveFocus())
  })

  it('falls back to Radix when the opener is gone', async () => {
    const user = userEvent.setup()

    function Vanishing() {
      const [open, setOpen] = useState(false)
      const [openerGone, setOpenerGone] = useState(false)
      return (
        <>
          {!openerGone && (
            <button type="button" onClick={() => setOpen(true)}>
              Open plan.pdf
            </button>
          )}
          <FilePreviewDialog
            file={open ? FILE : null}
            onClose={() => {
              setOpenerGone(true)
              setOpen(false)
            }}
          />
        </>
      )
    }

    render(<Vanishing />)
    await user.click(screen.getByRole('button', { name: 'Open plan.pdf' }))
    await screen.findByRole('dialog')

    await user.keyboard('{Escape}')

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(document.activeElement?.isConnected).toBe(true)
  })
})

function servePlan(): () => void {
  const restoreLayout = installLayoutObservers({ frameWidth: FAKE_FRAME_WIDTH, intersecting: true })
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const body = url.endsWith('/annotations')
      ? { annotations: [], canAnnotate: true }
      : url.endsWith('/preview')
        ? { url: 'https://example.test/plan.pdf', contentType: 'application/pdf' }
        : null
    return { ok: body !== null, status: body ? 200 : 404, json: async () => body ?? {} } as Response
  })
  return () => {
    restoreLayout()
    vi.restoreAllMocks()
  }
}

describe('Escape in the dialog', () => {
  it('closes Details first when it is pressed inside them, and gives the Details word its focus back', async () => {
    const restore = servePlan()
    try {
      const user = userEvent.setup()
      render(<Harness />)
      await user.click(screen.getByRole('button', { name: 'Open plan.pdf' }))
      await user.click(await screen.findByTestId('document-view-details-toggle'))
      expect(document.activeElement).toBe(screen.getByTestId('document-details'))

      await user.keyboard('{Escape}')

      expect(screen.getByRole('dialog')).toBeInTheDocument()
      expect(screen.queryByTestId('document-details')).toBeNull()
      await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('document-view-details-toggle')))
    } finally {
      restore()
    }
  })

  it('lays the tool in hand down first, and closes the document only when nothing is held', async () => {
    const restore = servePlan()
    try {
      const user = userEvent.setup()
      render(<Harness />)
      await user.click(screen.getByRole('button', { name: 'Open plan.pdf' }))
      fireEvent.click(await screen.findByTestId('inline-annotate'))
      expect(screen.getByTestId('inline-annotate')).toHaveAttribute('aria-pressed', 'true')

      await user.keyboard('{Escape}')
      expect(screen.getByRole('dialog')).toBeInTheDocument()
      expect(screen.getByTestId('inline-annotate')).toHaveAttribute('aria-pressed', 'false')

      await user.keyboard('{Escape}')
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    } finally {
      restore()
    }
  })
})
