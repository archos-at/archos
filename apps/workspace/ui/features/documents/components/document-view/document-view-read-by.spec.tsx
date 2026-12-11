import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DocumentView } from './document-view'
import { PRODUCT_NAME } from '@/lib/brand'
import { mockFile, openDetails } from './document-view.fixtures'

describe('DocumentView', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('the "Read by" panel', () => {
    it('renders the AI summary and the reading facts inside the panel when present', () => {
      render(
        <DocumentView placement="page"
          file={{
            ...mockFile,
            summary: 'A ground-floor plan of the east wing.',
            pageCount: 4,
            chunkCount: 12,
            contentTypes: ['text', 'table'],
            tags: ['Grundriss'],
          }}
          projectId="proj-1"
        />
      )
      openDetails()
      const panel = within(screen.getByRole('region', { name: `Read by ${PRODUCT_NAME}` }))
      expect(panel.getByText('A ground-floor plan of the east wing.')).toBeInTheDocument()
      expect(panel.getByText('4 pages read · Text, Tables')).toBeInTheDocument()
      expect(panel.getByText(`${PRODUCT_NAME} reads this as`)).toBeInTheDocument()
      expect(panel.getByText('Floor plan')).toBeInTheDocument()
      expect(panel.queryByText('Pages')).toBeNull()
      expect(panel.queryByText('Passages')).toBeNull()
      expect(panel.queryByText('Contents')).toBeNull()
    })
  })

  describe('the reading and its correction', () => {
    it('shows the reading as static chips, with no × and no input, until Correct is pressed', async () => {
      render(<DocumentView placement="page" file={{ ...mockFile, tags: ['Grundriss', 'Brandschutz'] }} projectId="proj-1" />)
      openDetails()

      const panel = within(screen.getByRole('region', { name: `Read by ${PRODUCT_NAME}` }))
      expect(panel.getByText('Floor plan')).toBeInTheDocument()
      expect(panel.getByText('Fire safety')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Remove tag Floor plan' })).toBeNull()
      expect(screen.queryByRole('textbox', { name: /add tag/i })).toBeNull()

      await userEvent.click(screen.getByRole('button', { name: 'Correct' }))

      expect(screen.getByRole('button', { name: 'Remove tag Floor plan' })).toBeInTheDocument()
      expect(screen.getByRole('textbox', { name: /add tag/i })).toBeInTheDocument()
    })

    it('saves a tag through the editor Correct opens, and hands the saved tags back to its parent', async () => {
      const user = userEvent.setup()
      const fetchMock = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue({ ok: true, json: async () => ({}) } as Response)
      const onTagsUpdated = vi.fn()
      const { rerender } = render(
        <DocumentView placement="page" file={{ ...mockFile, tags: ['Grundriss'] }} projectId="proj-1" onTagsUpdated={onTagsUpdated} />
      )
      openDetails()

      await user.click(screen.getByRole('button', { name: 'Correct' }))
      await user.type(screen.getByRole('textbox', { name: /add tag/i }), 'Brandschutz{Enter}')

      await waitFor(() =>
        expect(onTagsUpdated).toHaveBeenCalledWith('doc-1', ['Grundriss', 'Brandschutz'])
      )
      const call = fetchMock.mock.calls.find(([url]) => String(url) === '/api/documents/doc-1/tags')
      expect(call![1]).toMatchObject({ method: 'PATCH' })
      expect(JSON.parse((call![1] as RequestInit).body as string)).toEqual({
        tags: ['Grundriss', 'Brandschutz'],
      })

      rerender(
        <DocumentView placement="page"
          file={{ ...mockFile, tags: ['Grundriss', 'Brandschutz'] }}
          projectId="proj-1"
          onTagsUpdated={onTagsUpdated}
        />
      )
      await user.click(screen.getByRole('button', { name: 'Done' }))

      expect(screen.queryByRole('textbox', { name: /add tag/i })).toBeNull()
      expect(within(screen.getByRole('region', { name: `Read by ${PRODUCT_NAME}` })).getByText('Fire safety')).toBeInTheDocument()
    })

    it('shows a read-only viewer the reading, with no Correct and no editor', () => {
      render(
        <DocumentView placement="page" file={{ ...mockFile, tags: ['Grundriss'] }} projectId="proj-1" canManage={false} />
      )
      openDetails()

      expect(within(screen.getByRole('region', { name: `Read by ${PRODUCT_NAME}` })).getByText('Floor plan')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Correct' })).toBeNull()
      expect(screen.queryByRole('textbox', { name: /add tag/i })).toBeNull()
    })

    it('says the agent did not recognise a type, and offers Assign to a manager', async () => {
      render(<DocumentView placement="page" file={{ ...mockFile, tags: [] }} projectId="proj-1" />)
      openDetails()

      const panel = within(screen.getByRole('region', { name: `Read by ${PRODUCT_NAME}` }))
      expect(panel.getByText(`${PRODUCT_NAME} did not recognize a document type.`)).toBeInTheDocument()

      await userEvent.click(panel.getByRole('button', { name: 'Assign' }))

      expect(screen.getByRole('textbox', { name: /add tag/i })).toBeInTheDocument()
    })

    it('offers a read-only viewer of an untagged document no Assign', () => {
      render(<DocumentView placement="page" file={{ ...mockFile, tags: [] }} projectId="proj-1" canManage={false} />)
      openDetails()

      expect(screen.getByText(`${PRODUCT_NAME} did not recognize a document type.`)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Assign' })).toBeNull()
    })
  })

  describe('while the open document finishes indexing', () => {
    const detailsResponse = (details: unknown[]) =>
      ({ ok: true, json: async () => ({ details }) }) as Response
    const previewResponse = { ok: true, json: async () => ({ url: 'https://example.test/plan.pdf' }) } as Response

    it('asks for the visual descriptions again once the status moves, instead of keeping an early empty answer', async () => {
      let detailsCalls = 0
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
        if (String(input).includes('/visual-details')) {
          detailsCalls += 1
          return detailsCalls === 1
            ? detailsResponse([])
            : detailsResponse([{ page: 2, contentType: 'drawing', text: 'Ein Grundriss.' }])
        }
        return previewResponse
      })
      const reading = { ...mockFile, status: 'processing', contentTypes: ['text', 'drawing'] }
      const { rerender } = render(<DocumentView placement="page" file={reading} projectId="proj-1" />)
      openDetails()

      await waitFor(() => expect(detailsCalls).toBe(1))
      expect(screen.queryByTestId('page-readings')).toBeNull()

      rerender(<DocumentView placement="page" file={{ ...reading, status: 'completed' }} projectId="proj-1" />)

      expect(await screen.findByText('Ein Grundriss.')).toBeInTheDocument()
      expect(detailsCalls).toBe(2)
    })

    it('says a failed read of the descriptions failed, and asks again on retry', async () => {
      let detailsCalls = 0
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
        if (String(input).includes('/visual-details')) {
          detailsCalls += 1
          return detailsCalls === 1
            ? ({ ok: false, status: 500, json: async () => ({}) } as Response)
            : detailsResponse([{ page: 1, contentType: 'drawing', text: 'Ein Schnitt.' }])
        }
        return previewResponse
      })
      render(<DocumentView placement="page" file={{ ...mockFile, contentTypes: ['drawing'] }} projectId="proj-1" />)
      openDetails()

      expect(await screen.findByText('The descriptions could not be loaded.')).toBeInTheDocument()
      expect(screen.getByTestId('page-readings')).toBeInTheDocument()

      const details = screen.getByText('The descriptions could not be loaded.').parentElement!
      await userEvent.click(within(details).getByRole('button', { name: 'Try again' }))

      expect(await screen.findByText('Ein Schnitt.')).toBeInTheDocument()
      expect(detailsCalls).toBe(2)
    })

    it('adopts tags that arrive after the file was opened', () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(previewResponse)
      const { rerender } = render(
        <DocumentView placement="page" file={{ ...mockFile, status: 'processing', tags: null }} projectId="proj-1" />
      )
      openDetails()
      expect(screen.queryByText('Fire safety')).toBeNull()

      rerender(
        <DocumentView placement="page" file={{ ...mockFile, status: 'completed', tags: ['Brandschutz'] }} projectId="proj-1" />
      )

      expect(within(screen.getByRole('region', { name: `Read by ${PRODUCT_NAME}` })).getByText('Fire safety')).toBeInTheDocument()
    })

    it('says the document is still being read instead of an empty "Read by" panel', () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(previewResponse)
      render(<DocumentView placement="page" file={{ ...mockFile, status: 'processing' }} projectId="proj-1" />)
      openDetails()

      expect(screen.getByText(/still reading this document/i)).toBeInTheDocument()
      expect(screen.queryByText(/automatically detected on upload/i)).toBeNull()
    })

    it('says search finds the document already while its drawings are still being read', () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(previewResponse)
      render(<DocumentView placement="page" file={{ ...mockFile, status: 'processing', inFlight: { stage: 'reading', findable: true } }} projectId="proj-1" />)
      openDetails()

      expect(screen.getByText(/can already find this document by its text; its drawings are still being read/i)).toBeInTheDocument()
      expect(screen.queryByText(/still reading this document/i)).toBeNull()
    })

    it('shows no indexed heading or caption under a failed document', () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(previewResponse)
      render(<DocumentView placement="page" file={{ ...mockFile, status: 'failed' }} projectId="proj-1" />)
      openDetails()

      expect(screen.queryByRole('region', { name: `Read by ${PRODUCT_NAME}` })).toBeNull()
      expect(screen.queryByText(/still reading this document/i)).toBeNull()
      expect(screen.queryByText(/automatically detected on upload/i)).toBeNull()
    })

    it('replaces the pending line with the summary once it arrives', () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(previewResponse)
      const { rerender } = render(
        <DocumentView placement="page" file={{ ...mockFile, status: 'processing' }} projectId="proj-1" />
      )
      openDetails()
      rerender(
        <DocumentView placement="page"
          file={{ ...mockFile, status: 'completed', summary: 'Ein Brandschutzkonzept.' }}
          projectId="proj-1"
        />
      )

      expect(screen.getByText('Ein Brandschutzkonzept.')).toBeInTheDocument()
      expect(screen.queryByText(/still reading this document/i)).toBeNull()
      expect(screen.getByText(`${PRODUCT_NAME} did not recognize a document type.`)).toBeInTheDocument()
    })
  })
})
