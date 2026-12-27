import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DocumentView } from './document-view'
import { CurrentProjectProvider } from '@/features/projects/lib/current-project'
import { PRODUCT_NAME } from '@/lib/brand'
import { documentKey } from '../../lib/selection-key'
import { mockFile, openDetails } from './document-view.fixtures'

describe('DocumentView', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('names the document in the header and keeps its facts in Details, closed at first', () => {
    render(<DocumentView placement="page" file={mockFile} projectId="proj-1" />)
    expect(screen.getByRole('heading', { name: 'plan.pdf' })).toBeInTheDocument()
    expect(screen.queryByTestId('document-details')).toBeNull()

    openDetails()
    expect(screen.getByTestId('file-preview-facts')).toHaveTextContent(/1 MB/i)
  })

  it("names a closed project's file as such, under its name (ADR-0090)", () => {
    const closed = { id: 'proj-1', name: 'Seestadt D12', status: 'closed' as const, closedAt: null, readsBecauseClosed: false, lifecycle: { status: 'closed' as const, pausedAt: null, closedAt: null, closedOutcome: null, suggestedOutcome: null, endedOn: null, startedOn: null, suggestedEndedOn: null }, canChangeStatus: false }
    const { unmount } = render(
      <CurrentProjectProvider value={closed}>
        <DocumentView placement="page" file={mockFile} projectId="proj-1" />
      </CurrentProjectProvider>
    )
    const chip = screen.getByRole('img', { name: 'Seestadt D12 · closed' })
    expect(chip).toHaveAttribute('title', 'Seestadt D12 · closed')
    expect(within(chip).getByText('Seestadt D12 · closed')).toHaveClass('@max-sm:sr-only')
    unmount()

    render(
      <CurrentProjectProvider value={{ ...closed, status: 'active' }}>
        <DocumentView placement="page" file={mockFile} projectId="proj-1" />
      </CurrentProjectProvider>
    )
    expect(screen.queryByText('Seestadt D12 · closed')).toBeNull()
  })

  it("does not mark an Archiv file previewed inside a closed project", () => {
    render(
      <CurrentProjectProvider value={{ id: 'proj-1', name: 'Seestadt D12', status: 'closed', closedAt: null, readsBecauseClosed: false, lifecycle: { status: 'closed' as const, pausedAt: null, closedAt: null, closedOutcome: null, suggestedOutcome: null, endedOn: null, startedOn: null, suggestedEndedOn: null }, canChangeStatus: false }}>
        <DocumentView placement="page" file={mockFile} scope="officeShelf" />
      </CurrentProjectProvider>
    )
    expect(screen.queryByText('Seestadt D12 · closed')).toBeNull()
  })

  it('says above the plan only that the agent cannot quote the document yet', () => {
    const { unmount } = render(<DocumentView placement="page" file={mockFile} projectId="proj-1" />)
    expect(screen.queryByTestId('document-view-status')).toBeNull()
    unmount()

    render(<DocumentView placement="page" file={{ ...mockFile, status: 'processing' }} projectId="proj-1" />)
    const status = screen.getByTestId('document-view-status')
    expect(status).toHaveAttribute('data-tone', 'reading')
    expect(status).toHaveTextContent(`${PRODUCT_NAME} cannot cite this file until it has been read.`)
    expect(screen.queryByTestId('document-view-status-details')).toBeNull()
  })

  it('says the previous version is still searched when a new version failed', () => {
    const failed = { ...mockFile, status: 'failed', errorMessage: 'PDF is encrypted' }
    const { unmount } = render(
      <DocumentView placement="page" file={{ ...failed, versionState: 'published', versionCount: 2 }} projectId="proj-1" />
    )
    expect(screen.getByTestId('document-view-status')).toHaveTextContent(/still citing the previous revision/)
    openDetails()
    expect(screen.getByText(`${PRODUCT_NAME} couldn't read this document, so search can't find it.`)).toBeInTheDocument()
    expect(screen.getByText(/still use the previous revision/)).toBeInTheDocument()
    unmount()

    render(<DocumentView placement="page" file={{ ...failed, versionState: 'published', versionCount: 1 }} projectId="proj-1" />)
    expect(screen.getByTestId('document-view-status')).toHaveTextContent(`Reading failed. ${PRODUCT_NAME} cannot cite this file.`)
    openDetails()
    expect(screen.queryByText(/still use the previous revision/)).toBeNull()
  })

  describe('where the document stands, in Details', () => {
    it('says the state beside the facts once the document has a history', () => {
      render(<DocumentView placement="page" file={{ ...mockFile, versionState: 'in_review', versionCount: 2 }} />)
      openDetails()

      expect(screen.getByTestId('file-preview-lifecycle-badge')).toHaveTextContent('In review')
    })

    it('stays silent on an ordinary upload', () => {
      render(<DocumentView placement="page" file={{ ...mockFile, versionState: 'published', versionCount: 1 }} />)
      openDetails()

      expect(screen.queryByTestId('file-preview-lifecycle-badge')).not.toBeInTheDocument()
    })
  })

  it('surfaces the failure reason and a retry-ingestion affordance for failed documents', () => {
    render(<DocumentView placement="page" file={{ ...mockFile, status: 'failed', errorMessage: 'dispatch_failed' }} projectId="proj-1" />)
    fireEvent.click(screen.getByTestId('document-view-status-details'))
    expect(screen.getByTestId('document-details')).toBeInTheDocument()
    expect(screen.getByText('Reading failed')).toBeDefined()
    expect(screen.getByText("Reading couldn't be started. Try again.")).toBeDefined()
    expect(screen.getByRole('button', { name: /read again/i })).toBeDefined()
    expect(screen.queryByText('dispatch_failed')).toBeNull()
  })

  describe('asking a colleague, in Details', () => {
    const page = { ...mockFile, filename: 'Bemusterung.md', contentType: 'text/markdown', authoredBy: 'user' as const }
    it.each([
      ['a file the agent has read', { ...mockFile, status: 'completed' }, true],
      ['a file the agent is still reading', { ...mockFile, status: 'processing' }, false],
      ['a page the agent has not read yet', { ...page, status: 'stored' }, true],
      ['a page that is held back', { ...page, status: 'quarantined' }, false],
    ])('%s', (_, file, offered) => {
      render(<DocumentView placement="page" file={file} projectId="proj-1" canCollaborate />)
      openDetails()
      expect(screen.queryAllByRole('button', { name: 'Ask a colleague' })).toHaveLength(offered ? 1 : 0)
    })
  })

  describe('the file operations', () => {
    it('puts them behind the header ⋯ with Download, and not in Details', async () => {
      const user = userEvent.setup()
      render(<DocumentView placement="page" file={mockFile} projectId="proj-1" />)
      openDetails()

      expect(screen.queryByRole('button', { name: /delete document/i })).toBeNull()
      expect(screen.queryByRole('button', { name: /^download$/i })).toBeNull()
      await user.click(screen.getByTestId('document-actions-trigger'))

      expect(await screen.findByRole('menuitem', { name: /rename/i })).toBeInTheDocument()
      expect(screen.getByRole('menuitem', { name: /delete/i })).toBeInTheDocument()
      expect(screen.getByRole('menuitem', { name: /^download/i })).toBeInTheDocument()
    })

    it('shows the rename, and keeps the file name reachable on the title', () => {
      render(
        <DocumentView placement="page"
          file={{ ...mockFile, displayName: 'Einreichplan EG.pdf' }}
          projectId="proj-1"
        />
      )

      const heading = screen.getByRole('heading', { name: 'Einreichplan EG.pdf' })
      expect(heading).toHaveAttribute('title', expect.stringContaining('plan.pdf'))
    })

    it('closes itself once the document it describes has been deleted', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({})))
      const onClose = vi.fn()
      const onDeleted = vi.fn()
      const user = userEvent.setup()
      render(
        <DocumentView placement="page"
          file={mockFile}
          projectId="proj-1"
          onClose={onClose}
          onDeleted={onDeleted}
        />
      )

      await user.click(screen.getByTestId('document-actions-trigger'))
      await user.click(await screen.findByRole('menuitem', { name: /delete/i }))
      await user.click(await screen.findByTestId('document-delete-confirm'))

      await waitFor(() => expect(onDeleted).toHaveBeenCalledWith('doc-1'))
      expect(onClose).toHaveBeenCalled()
    })

    it('moves and duplicates a file, as its row does', async () => {
      const onCopy = vi.fn(async () => 1)
      const user = userEvent.setup()
      render(<DocumentView placement="page" file={{ ...mockFile, folderId: 'f-1' }} projectId="proj-1" onCopy={onCopy} />)
      await user.click(screen.getByTestId('document-actions-trigger'))
      expect(await screen.findByTestId('document-action-move')).toBeInTheDocument()
      await user.click(screen.getByTestId('document-action-duplicate'))
      expect(onCopy).toHaveBeenCalledWith([documentKey('doc-1')], 'f-1')
    })

    it('offers a read-only viewer nothing that mutates', async () => {
      const user = userEvent.setup()
      render(<DocumentView placement="page" file={mockFile} projectId="proj-1" canManage={false} />)
      await user.click(screen.getByTestId('document-actions-trigger'))

      expect(await screen.findByRole('menuitem', { name: /^download/i })).toBeInTheDocument()
      expect(screen.queryByRole('menuitem', { name: /rename/i })).toBeNull()
      expect(screen.queryByTestId('document-action-move')).toBeNull()
      expect(screen.queryByRole('menuitem', { name: /delete/i })).toBeNull()
    })
  })
})
