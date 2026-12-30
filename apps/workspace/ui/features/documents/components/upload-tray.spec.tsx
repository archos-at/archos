import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { UploadTray } from './upload-tray'

const requestQuarantineRelease = vi.fn(async (_documentId: string) => ({ notified: 1 }))
const reviewAccess = vi.fn(async (_documentId: string) => ({ canReview: false, canAskForReview: true }))
const releaseQuarantinedDocument = vi.fn(async (_documentId: string) => ({ status: 'processing' }))
const { watchDocuments } = vi.hoisted(() => ({ watchDocuments: vi.fn() }))
vi.mock('../orchestrator', () => ({ UploadOrchestrator: { watchDocuments } }))
vi.mock('@/adapters/api/upload-screening-client', () => ({
  requestQuarantineRelease: (documentId: string) => requestQuarantineRelease(documentId),
  getQuarantineReviewAccess: (documentId: string) => reviewAccess(documentId),
  releaseQuarantinedDocument: (documentId: string) => releaseQuarantinedDocument(documentId),
}))
import type { TrackedFile } from '../types'
import { filesCopy } from '@/i18n/namespaces/files'

const EN_CRASHED = filesCopy.messages.en.ingestFailure.crashed

const tracked = (overrides: Partial<TrackedFile> = {}): TrackedFile => ({
  id: 'f1',
  fileName: 'Brandschutzkonzept.pdf',
  fileSize: 4_000_000,
  status: 'uploading',
  progress: 0,
  collectionName: 'proj-1',
  ...overrides,
})

function renderTray(files: TrackedFile[], overrides: Partial<Parameters<typeof UploadTray>[0]> = {}) {
  return render(<UploadTray files={files} onRetry={vi.fn()} {...overrides} />)
}

const track = () => screen.getByTestId('upload-tray-track')

describe('UploadTray', () => {
  describe('honest progress', () => {
    it('states a real percentage only while bytes are actually moving', () => {
      renderTray([tracked({ uploadStartedAt: 1, bytesUploaded: 1_000_000 })])

      expect(track()).toHaveAttribute('aria-valuenow', '25')
      expect(within(screen.getByTestId('upload-row')).getByText('25%')).toBeDefined()
    })

    it('moves the status word when the status changes, never with the percentage', () => {
      const sending = (bytesUploaded: number) => tracked({ uploadStartedAt: 1, bytesUploaded })
      const view = renderTray([sending(1_000_000)])

      view.rerender(<UploadTray files={[sending(2_000_000)]} onRetry={vi.fn()} />)
      expect(within(screen.getByTestId('upload-row')).getByText('50%').closest('.animate-text-lands')).toBeNull()

      view.rerender(<UploadTray files={[tracked({ status: 'ingesting' })]} onRetry={vi.fn()} />)
      expect(within(screen.getByTestId('upload-row')).getByText('Reading').closest('.animate-text-lands')).not.toBeNull()
    })

    it('omits aria-valuenow entirely while the backend reads — the ARIA form of "no position exists"', () => {
      renderTray([tracked({ status: 'ingesting' })])

      expect(track()).not.toHaveAttribute('aria-valuenow')
      expect(screen.getByText(/no time estimate/i)).toBeDefined()
    })

    it('says „unchanged – already here" when the server already held these bytes', () => {
      renderTray([tracked({ status: 'success', unchanged: true, bytesUploaded: 4_000_000 })])

      const row = screen.getByTestId('upload-row')
      expect(within(row).getByTestId('upload-row-unchanged')).toHaveTextContent('Unchanged – already here')
      expect(within(row).queryByText('Citable')).toBeNull()
    })

    it('says a file waits its turn while the file service has it queued', () => {
      renderTray([tracked({ status: 'ingesting', serverFileId: 'doc-1', inFlight: { stage: 'queued' } })])

      const row = screen.getByTestId('upload-row')
      expect(within(row).getByText('Waiting')).toBeDefined()
      expect(within(row).queryByText('Reading')).toBeNull()
    })

    it('says what a waiting read waits for and when the service tries again', () => {
      renderTray([
        tracked({
          status: 'ingesting',
          serverFileId: 'doc-1',
          inFlight: { stage: 'waiting', waitingFor: 'provider_refused_payment', retryAt: '2026-12-08T10:15:00Z' },
        }),
      ])

      const row = screen.getByTestId('upload-row')
      expect(within(row).getByText('Waiting')).toBeDefined()
      expect(within(row).getByTestId('upload-row-waiting')).toHaveTextContent(/Reading service limit reached · Tries again at \d{2}:\d{2}/)
    })

    it('says a file is being read while the service reads it', () => {
      renderTray([tracked({ status: 'ingesting', serverFileId: 'doc-1', inFlight: { stage: 'reading', findable: false } })])

      expect(within(screen.getByTestId('upload-row')).getByText('Reading')).toBeDefined()
      expect(screen.queryByTestId('upload-row-waiting')).toBeNull()
      expect(screen.queryByTestId('upload-row-findable')).toBeNull()
    })

    it('says a file search finds already, offers to open it, and keeps following it', async () => {
      const onOpenDocument = vi.fn()
      renderTray([tracked({ status: 'ingesting', serverFileId: 'doc-1', inFlight: { stage: 'reading', findable: true } })], { onOpenDocument })

      const row = screen.getByTestId('upload-row')
      expect(row).toHaveAttribute('data-phase', 'processing')
      expect(within(row).getByText('Searchable')).toBeDefined()
      expect(within(row).getByTestId('upload-row-findable')).toHaveTextContent('Can be searched and opened; drawings are still being read')
      await userEvent.click(within(row).getByRole('button', { name: 'Open' }))
      expect(onOpenDocument).toHaveBeenCalledWith('doc-1')
    })

    it('never invents a number for a queued file', () => {
      renderTray([tracked({ status: 'uploading' })])

      const row = screen.getByTestId('upload-row')
      expect(row).toHaveAttribute('data-phase', 'queued')
      expect(within(row).getByText('Waiting')).toBeDefined()
      expect(within(row).queryByText(/%/)).toBeNull()
    })

    it('reports batch progress by bytes, so one large file cannot be masked by many small ones', () => {
      renderTray([
        tracked({ id: 'model', fileName: 'Wohnbau.ifc', fileSize: 96_000_000, uploadStartedAt: 1, bytesUploaded: 0 }),
        tracked({ id: 'a', fileName: 'a.pdf', fileSize: 2_000_000, status: 'success' }),
        tracked({ id: 'b', fileName: 'b.pdf', fileSize: 2_000_000, status: 'success' }),
      ])

      expect(track()).toHaveAttribute('aria-valuenow', '4')
    })
  })

  describe('what the header says', () => {
    it('separates what landed from what did not', () => {
      renderTray([
        tracked({ id: 'a', status: 'success' }),
        tracked({ id: 'b', fileName: 'b.pdf', status: 'failed', errorMessage: 'File too large' }),
      ])

      expect(screen.getByText('1 added · 1 failed')).toBeDefined()
      expect(screen.getByText('File too large')).toBeDefined()
    })

    it('says a read failure in words, from the reason the file service sent', () => {
      renderTray([tracked({ status: 'failed', serverFileId: 'doc-1', errorMessage: 'crashed' })])

      expect(screen.getByTestId('upload-row-failure')).toHaveTextContent(EN_CRASHED)
      expect(screen.queryByText('crashed')).toBeNull()
      expect(screen.queryByRole('button', { name: 'Details' })).toBeNull()
    })
  })

  describe('control and recovery', () => {
    it('offers no cancel for a file the backend has already taken', () => {
      renderTray([tracked({ status: 'ingesting' })], { onCancel: vi.fn() })
      expect(screen.queryByRole('button', { name: /cancel upload/i })).toBeNull()
    })

    it('retries every failure at once', async () => {
      const onRetry = vi.fn()
      const user = userEvent.setup()
      renderTray(
        [
          tracked({ id: 'a', status: 'failed', errorMessage: 'boom' }),
          tracked({ id: 'b', fileName: 'b.pdf', status: 'failed', errorMessage: 'boom' }),
          tracked({ id: 'c', fileName: 'c.pdf', status: 'success' }),
        ],
        { onRetry }
      )

      await user.click(screen.getByRole('button', { name: 'Retry failed' }))
      expect(onRetry.mock.calls.map(([id]) => id)).toEqual(['a', 'b'])
    })

    it('offers no retry-all while the batch is still running', () => {
      renderTray([tracked({ uploadStartedAt: 1 }), tracked({ id: 'b', status: 'failed' })])
      expect(screen.queryByRole('button', { name: 'Retry failed' })).toBeNull()
    })
  })

  describe('on a phone', () => {
    it('shows the labelled retry even when the failure came without a reason', () => {
      renderTray([tracked({ status: 'failed' })])
      expect(screen.getByTestId('upload-row-retry')).toBeDefined()
    })

    it('offers no labelled retry for a failure a retry would only repeat', () => {
      renderTray([tracked({ status: 'failed', errorMessage: 'refused', retryable: false })])
      expect(screen.queryByTestId('upload-row-retry')).toBeNull()
    })
  })

  describe('without a connection', () => {
    const setOnline = (value: boolean) => {
      Object.defineProperty(window.navigator, 'onLine', { value, configurable: true })
    }
    afterEach(() => setOnline(true))

    it('says so instead of claiming progress, and recovers when the link returns', () => {
      renderTray([tracked({ uploadStartedAt: 1, bytesUploaded: 1_000_000 })])
      expect(screen.queryByText(/no connection/i)).toBeNull()

      act(() => {
        setOnline(false)
        window.dispatchEvent(new Event('offline'))
      })
      expect(screen.getByText(/no connection/i)).toBeDefined()
      expect(screen.getByTestId('upload-tray-glyph')).toHaveAttribute('data-tone', 'offline')

      act(() => {
        setOnline(true)
        window.dispatchEvent(new Event('online'))
      })
      expect(screen.queryByText(/no connection/i)).toBeNull()
    })
  })

  describe('getting out of the way', () => {
    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it('still retires when the parent keeps re-rendering the same settled batch', () => {
      const onDismiss = vi.fn()
      const { rerender } = renderTray([tracked({ status: 'success' })], { onDismiss })

      for (let second = 0; second < 6; second++) {
        act(() => vi.advanceTimersByTime(1_000))
        rerender(<UploadTray files={[tracked({ status: 'success' })]} onRetry={vi.fn()} onDismiss={(ids) => onDismiss(ids)} />)
      }

      expect(onDismiss).toHaveBeenCalledWith(['f1'])
    })

    it('retires the next clean batch after one dismissed from under the pointer', async () => {
      const onDismiss = vi.fn()
      const { rerender } = renderTray([tracked({ status: 'failed', errorMessage: 'boom' })], { onDismiss })
      const tray = screen.getByTestId('upload-tray')

      act(() => {
        tray.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
      })
      rerender(<UploadTray files={[]} onRetry={vi.fn()} onDismiss={onDismiss} />)
      act(() => vi.advanceTimersByTime(1_000))

      rerender(<UploadTray files={[tracked({ id: 'next', status: 'success' })]} onRetry={vi.fn()} onDismiss={onDismiss} />)
      act(() => vi.advanceTimersByTime(6_000))
      expect(onDismiss).toHaveBeenCalledWith(['next'])
    })

    it('retires once the tray is let go again', () => {
      const onDismiss = vi.fn()
      renderTray([tracked({ status: 'success' })], { onDismiss })

      const collapse = screen.getByRole('button', { name: 'Hide files' })
      act(() => collapse.focus())
      act(() => vi.advanceTimersByTime(60_000))
      expect(onDismiss).not.toHaveBeenCalled()

      act(() => collapse.blur())
      act(() => vi.advanceTimersByTime(6_000))
      expect(onDismiss).toHaveBeenCalledWith(['f1'])
    })

    it('stays put when something failed — an unread failure carries an action', () => {
      const onDismiss = vi.fn()
      renderTray([tracked({ id: 'a', status: 'success' }), tracked({ id: 'b', status: 'failed' })], { onDismiss })

      vi.advanceTimersByTime(60_000)
      expect(onDismiss).not.toHaveBeenCalled()
    })
  })

  describe('a file the content check held back (ADR-0086)', () => {
    const VERDICT = { reasons: [{ kind: 'term' as const, term: 'Lohnzettel', pages: [2] }], checked: 'full' as const }
    const held = (overrides: Partial<TrackedFile> = {}) =>
      tracked({ id: 'h', fileName: 'Lohnzettel_03.pdf', status: 'held', serverFileId: 'doc-h', quarantine: VERDICT, ...overrides })

    it('says held back, in the warning colour, with what was found — never failed', () => {
      renderTray([held()])

      const row = screen.getByTestId('upload-row')
      expect(row).toHaveAttribute('data-phase', 'held')
      const label = within(row).getByText('Held back')
      expect(label.closest('.text-warning')).not.toBeNull()
      expect(within(row).queryByText('Failed')).toBeNull()
      expect(within(screen.getByTestId('upload-row-held')).getByText(/Lohnzettel/)).toBeDefined()
      expect(screen.queryByTestId('upload-row-held-page-2')).toBeNull()
    })

    it('lets whoever may decide allow it from the row, after the question, and reads it again', async () => {
      reviewAccess.mockResolvedValueOnce({ canReview: true, canAskForReview: false })
      const user = userEvent.setup()
      renderTray([held()])

      await user.click(await screen.findByTestId('upload-row-allow'))
      expect(releaseQuarantinedDocument).not.toHaveBeenCalled()
      await user.click(screen.getByTestId('upload-row-allow-confirm'))
      expect(releaseQuarantinedDocument).toHaveBeenCalledWith('doc-h')
      expect(await screen.findByTestId('upload-row-allow-done')).toBeDefined()
      expect(screen.queryByTestId('upload-row-request-review')).toBeNull()
      expect(watchDocuments).toHaveBeenCalledWith(['h'])
    })

    it('asks again when the question of who may decide could not be asked, rather than offering nothing', async () => {
      reviewAccess.mockRejectedValueOnce(new Error('offline'))
      const user = userEvent.setup()
      renderTray([held()])

      await user.click(await screen.findByTestId('upload-row-allow-retry'))
      expect(await screen.findByTestId('upload-row-request-review')).toBeDefined()
    })

    it('takes the allow away once someone else decided first', async () => {
      reviewAccess.mockResolvedValueOnce({ canReview: true, canAskForReview: false })
      const { ApiRequestError } = await import('@/adapters/api/api-error')
      releaseQuarantinedDocument.mockRejectedValueOnce(new ApiRequestError('gone', 409))
      const user = userEvent.setup()
      renderTray([held()])

      await user.click(await screen.findByTestId('upload-row-allow'))
      await user.click(screen.getByTestId('upload-row-allow-confirm'))
      await waitFor(() => expect(screen.queryByTestId('upload-row-allow')).toBeNull())
    })

    it('is not retried by „Retry failed", and has no retry of its own', async () => {
      const onRetry = vi.fn()
      const user = userEvent.setup()
      renderTray([held(), tracked({ id: 'f', fileName: 'b.pdf', status: 'failed', errorMessage: 'boom' })], { onRetry })

      await user.click(screen.getByRole('button', { name: 'Retry failed' }))
      expect(onRetry.mock.calls.map(([id]) => id)).toEqual(['f'])
      const heldRow = screen.getAllByTestId('upload-row').find((row) => row.getAttribute('data-phase') === 'held')!
      expect(within(heldRow).queryByRole('button', { name: 'Retry' })).toBeNull()
    })

    it('offers no „Retry failed" when nothing but a held file is left', () => {
      renderTray([held(), tracked({ id: 'ok', fileName: 'ok.pdf', status: 'success' })])
      expect(screen.queryByRole('button', { name: 'Retry failed' })).toBeNull()
    })

    describe('a file refused because the document it would replace is held', () => {
      const SENTENCE =
        '“Lohnzettel_03.pdf” would replace a file that is held back and waits in quarantine for review. Once someone allows it through or deletes it, you can upload the new one.'
      const replacing = (ownUpload: boolean) =>
        held({
          serverFileId: undefined,
          errorMessage: SENTENCE,
          retryable: false,
          replacesHeld: { documentId: 'doc-earlier', ownUpload },
        })

      it('says its own sentence, not that a reason was not stored', () => {
        renderTray([replacing(true)])

        const row = screen.getByTestId('upload-row')
        expect(row).toHaveAttribute('data-phase', 'held')
        expect(screen.getByTestId('upload-row-held-replaces')).toHaveTextContent(SENTENCE)
        expect(within(row).queryByText(/not stored or cannot be read/)).toBeNull()
        expect(within(row).queryByText('Failed')).toBeNull()
      })

      it('lets the uploader of the held file ask for its review from the row', async () => {
        const user = userEvent.setup()
        renderTray([replacing(true)])

        await user.click(await screen.findByTestId('upload-row-request-review'))
        expect(requestQuarantineRelease).toHaveBeenCalledWith('doc-earlier')
      })

      it('offers no request to someone who did not upload the held file (a reviewer decides it)', () => {
        renderTray([replacing(false)])
        expect(screen.queryByTestId('upload-row-request-review')).toBeNull()
      })
    })

    it('heads the batch with what was held, and marks it with a warning, not a check', () => {
      const { rerender } = renderTray([held()])
      expect(screen.getByText('1 document held back')).toBeDefined()
      expect(screen.getByTestId('upload-tray-glyph')).toHaveAttribute('data-tone', 'warning')

      rerender(<UploadTray files={[held(), tracked({ id: 'ok', fileName: 'ok.pdf', status: 'success' })]} onRetry={vi.fn()} />)
      expect(screen.getByText('1 added · 1 held back')).toBeDefined()

      rerender(
        <UploadTray
          files={[held(), tracked({ id: 'f', fileName: 'b.pdf', status: 'failed', errorMessage: 'boom' })]}
          onRetry={vi.fn()}
        />
      )
      expect(screen.getByTestId('upload-tray-glyph')).toHaveAttribute('data-tone', 'destructive')
    })

    describe('the batch', () => {
      beforeEach(() => {
        vi.useFakeTimers({ shouldAdvanceTime: true })
      })

      afterEach(() => {
        vi.useRealTimers()
      })

      it('does not retire itself while anything is held', () => {
        const onDismiss = vi.fn()
        renderTray([tracked({ id: 'ok', status: 'success' }), held()], { onDismiss })

        vi.advanceTimersByTime(60_000)
        expect(onDismiss).not.toHaveBeenCalled()
      })
    })
  })

  describe('a file that seems to belong to another project', () => {
    const OTHER = { projectId: 'p-2', projectName: '2024_017 Lindengasse' }
    const elsewhere = (id: string, over: Partial<TrackedFile> = {}) => tracked({ id, fileName: `2024_017_${id}.pdf`, status: 'success', serverFileId: `doc-${id}`, mayBelongTo: OTHER, ...over })

    beforeEach(() => window.localStorage.clear())

    it('is one line for all of them, and moves them on a press', async () => {
      const onMoveElsewhere = vi.fn(async () => new Set(['doc-a']))
      const onDismiss = vi.fn()
      renderTray([elsewhere('a'), elsewhere('b', { status: 'ingesting' }), tracked({ id: 'c', status: 'success', serverFileId: 'doc-c' })], { onMoveElsewhere, onDismiss })

      expect(screen.getByText('2 files look like they belong to another project')).toBeDefined()
      expect(screen.getAllByTestId('elsewhere-line')).toHaveLength(1)
      await userEvent.click(screen.getByTestId('elsewhere-move'))
      expect(onMoveElsewhere).toHaveBeenCalledExactlyOnceWith(['doc-a', 'doc-b'], { target: { scope: 'project', projectId: 'p-2' }, shelfName: OTHER.projectName })
      await waitFor(() => expect(onDismiss).toHaveBeenCalledWith(['a']))
    })

    it('is not asked about again in this project once its files were left here', async () => {
      const { unmount } = renderTray([elsewhere('a')], { onMoveElsewhere: vi.fn() })
      await userEvent.click(screen.getByTestId('elsewhere-leave'))
      expect(screen.queryByTestId('elsewhere-bar')).toBeNull()
      unmount()

      const later = renderTray([elsewhere('b')], { onMoveElsewhere: vi.fn() })
      expect(screen.queryByTestId('elsewhere-bar')).toBeNull()
      later.unmount()

      renderTray([elsewhere('c', { collectionName: 'proj-3' })], { onMoveElsewhere: vi.fn() })
      expect(screen.getByTestId('elsewhere-bar')).toBeDefined()
    })

    it.each(['held', 'failed', 'uploading', 'canceled'] as const)('says nothing of a file that is %s', (status) => {
      renderTray([elsewhere('a', { status })], { onMoveElsewhere: vi.fn() })
      expect(screen.queryByTestId('elsewhere-bar')).toBeNull()
    })

    it('keeps the tray open until it is answered', () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      const onDismiss = vi.fn()
      renderTray([elsewhere('a')], { onMoveElsewhere: vi.fn(), onDismiss })
      vi.advanceTimersByTime(60_000)
      expect(onDismiss).not.toHaveBeenCalled()
      vi.useRealTimers()
    })
  })

  describe('a file stored and not read', () => {
    it('says filed, muted, and never citable', () => {
      renderTray([tracked({ status: 'stored', serverFileId: 'doc-s' })])

      const row = screen.getByTestId('upload-row')
      expect(row).toHaveAttribute('data-phase', 'stored')
      const label = within(row).getByText('Filed')
      expect(label.closest('.text-muted-foreground')).not.toBeNull()
      expect(within(row).queryByText('Citable')).toBeNull()
      expect(screen.getByText('1 document added')).toBeDefined()
    })
  })
})
