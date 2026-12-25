import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DocumentView } from './document-view'
import { mockFile, openDetails } from './document-view.fixtures'

describe('DocumentView', () => {
  describe('a file held back by the content check (ADR-0086)', () => {
    const HELD = {
      ...mockFile,
      status: 'quarantined',
      quarantine: { reasons: [{ kind: 'term' as const, term: 'Lohnzettel', count: 2, pages: [2, 5] }], checked: 'full' as const },
    }

    const stubHeld = (access: { canReview: boolean; canAskForReview: boolean }) => {
      const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/documents/doc-1/quarantine') return Response.json(access)
        if (url === '/api/documents/doc-1/quarantine/release' && init?.method === 'POST') {
          return Response.json({ id: 'doc-1', status: 'uploaded' })
        }
        if (url === '/api/documents/doc-1/quarantine/request-release' && init?.method === 'POST') {
          return Response.json({ id: 'doc-1', notified: 2 })
        }
        if (url === '/api/documents/doc-1' && init?.method === 'DELETE') return new Response(null, { status: 204 })
        return new Response(null, { status: 404 })
      })
      vi.stubGlobal('fetch', fetchMock)
      return fetchMock
    }
    const called = (fetchMock: ReturnType<typeof stubHeld>, url: string, method: string): boolean =>
      fetchMock.mock.calls.some(([calledUrl, init]) => calledUrl === url && init?.method === method)

    afterEach(() => vi.unstubAllGlobals())

    it('offers a reviewer „Zulassen", asks first, and shows the file being read once allowed', async () => {
      const fetchMock = stubHeld({ canReview: true, canAskForReview: false })
      const onReingested = vi.fn()
      const user = userEvent.setup()
      render(<DocumentView placement="page" file={HELD} projectId="proj-1" onReingested={onReingested} />)
      expect(screen.getByTestId('document-view-status')).toHaveAttribute('data-tone', 'held')
      await user.click(screen.getByTestId('document-view-status-details'))

      await user.click(await screen.findByTestId('preview-held-release'))
      expect(screen.getByRole('dialog')).toHaveTextContent(/language models see its content/)
      expect(called(fetchMock, '/api/documents/doc-1/quarantine/release', 'POST')).toBe(false)
      expect(screen.queryByTestId('preview-held-request-review')).toBeNull()

      await user.click(screen.getByTestId('preview-held-release-confirm'))
      await waitFor(() => expect(onReingested).toHaveBeenCalledWith('doc-1', 'uploaded'))
      expect(called(fetchMock, '/api/documents/doc-1/quarantine/release', 'POST')).toBe(true)
    })

    it("lets a reviewer delete it with the document's own delete question, and closes", async () => {
      const fetchMock = stubHeld({ canReview: true, canAskForReview: false })
      const onDeleted = vi.fn()
      const onClose = vi.fn()
      const user = userEvent.setup()
      render(<DocumentView placement="page" file={HELD} projectId="proj-1" onDeleted={onDeleted} onClose={onClose} />)
      openDetails()

      await user.click(await screen.findByTestId('preview-held-delete'))
      expect(await screen.findByRole('dialog')).toHaveTextContent(/does not go to the bin/)
      await user.click(await screen.findByTestId('document-delete-confirm'))

      await waitFor(() => expect(onDeleted).toHaveBeenCalledWith('doc-1'))
      expect(onClose).toHaveBeenCalled()
      expect(called(fetchMock, '/api/documents/doc-1', 'DELETE')).toBe(true)
      expect(called(fetchMock, '/api/documents/doc-1/bin', 'POST')).toBe(false)
    })

    it('offers the uploader who may not decide „Prüfung anfragen" instead', async () => {
      const fetchMock = stubHeld({ canReview: false, canAskForReview: true })
      const user = userEvent.setup()
      render(<DocumentView placement="page" file={HELD} projectId="proj-1" />)
      openDetails()

      const ask = await screen.findByTestId('preview-held-request-review')
      expect(ask).toHaveTextContent('Ask for a review')
      expect(screen.queryByTestId('preview-held-release')).toBeNull()
      expect(screen.queryByTestId('preview-held-delete')).toBeNull()

      await user.click(ask)
      await waitFor(() => expect(ask).toHaveTextContent('Review requested'))
      expect(called(fetchMock, '/api/documents/doc-1/quarantine/request-release', 'POST')).toBe(true)
    })

    it('offers nothing to a reader who may do neither, and still says what was found', async () => {
      const fetchMock = stubHeld({ canReview: false, canAskForReview: false })
      render(<DocumentView placement="page" file={HELD} projectId="proj-1" />)
      openDetails()

      await waitFor(() =>
        expect(fetchMock.mock.calls.some(([url]) => url === '/api/documents/doc-1/quarantine')).toBe(true)
      )
      expect(within(screen.getByTestId('preview-held')).getByTestId('preview-held-findings')).toBeInTheDocument()
      expect(screen.queryByTestId('preview-held-review')).toBeNull()
      expect(screen.queryByTestId('preview-held-request-review')).toBeNull()
    })

    it('offers to read the rights again when that failed', async () => {
      const fetchMock = stubHeld({ canReview: true, canAskForReview: false })
      const answer = fetchMock.getMockImplementation()!
      let down = true
      fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
        if (url !== '/api/documents/doc-1/quarantine' || !down) return answer(url, init)
        down = false
        return new Response(null, { status: 500 })
      })
      const user = userEvent.setup()
      render(<DocumentView placement="page" file={HELD} projectId="proj-1" />)
      openDetails()

      await user.click(await screen.findByTestId('preview-held-retry'))
      expect(await screen.findByTestId('preview-held-release')).toBeInTheDocument()
    })
  })
})
