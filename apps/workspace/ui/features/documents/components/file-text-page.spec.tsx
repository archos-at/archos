import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { DocumentView } from './document-view/document-view'
import { FileTextPage } from './file-text-page'

describe('DocumentView', () => {
  describe('text-shaped documents', () => {
    const textFile = (contentType: string, filename: string) => ({
      id: 'doc-text',
      filename,
      displayName: null,
      authoredBy: 'agent' as const,
      fileSize: 2048,
      contentType,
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
    })

    it('renders a Markdown document instead of the no-preview mock', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ text: '# Fluchtwege\n\nZwei je Nutzungseinheit.', truncated: false }),
      } as Response)

      render(<DocumentView placement="page" file={textFile('text/markdown', 'notiz.md')} projectId="proj-1" />)

      expect(await screen.findByRole('heading', { name: 'Fluchtwege' })).toBeDefined()
      expect(screen.queryByText(/no inline preview/i)).toBeNull()
    })

    it('reads a CSV as a table, sniffing the semicolon a German export uses', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          text: 'Bauteil;U-Wert\nAußenwand;0,20\n',
          truncated: false,
        }),
      } as Response)

      render(<DocumentView placement="page" file={textFile('text/csv', 'katalog.csv')} projectId="proj-1" />)

      expect(await screen.findByRole('columnheader', { name: 'Bauteil' })).toBeDefined()
      expect(screen.getByRole('columnheader', { name: 'U-Wert' })).toBeDefined()
      expect(screen.getByRole('cell', { name: 'Außenwand' })).toBeDefined()
    })

    it('says so when only the beginning of a file is shown', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ text: 'Zeile eins\nZeile zwei', truncated: true }),
      } as Response)

      render(<DocumentView placement="page" file={textFile('text/plain', 'protokoll.txt')} projectId="proj-1" />)

      expect(await screen.findByText(/only the beginning of this file is shown/i)).toBeDefined()
    })

    it('asks the text route, not the presign route', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ text: 'x', truncated: false }),
      } as Response)

      render(<DocumentView placement="page" file={textFile('text/plain', 'a.txt')} projectId="proj-1" />)

      await waitFor(() => expect(fetchSpy).toHaveBeenCalled())
      const asked = fetchSpy.mock.calls.map((call) => String(call[0]))
      expect(asked.some((url) => url.endsWith('/api/documents/doc-text/text'))).toBe(true)
      expect(asked.some((url) => url.endsWith('/preview'))).toBe(false)
    })

    it('offers a retry when the text fetch fails, the same way the URL path does', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: false,
        status: 500,
        json: async () => ({}),
      } as Response)

      render(<DocumentView placement="page" file={textFile('text/plain', 'a.txt')} projectId="proj-1" />)

      expect(await screen.findByRole('button', { name: /try again/i })).toBeDefined()
    })
  })
})

const schedule = (doors: number) => ['Tür;Breite', ...Array.from({ length: doors }, (_, n) => `T${n + 1};0,90`)].join('\n')

const show = (text: string, truncated = false) =>
  render(<FileTextPage text={text} truncated={truncated} contentType="text/csv" truncatedLabel="Only the beginning" />)

describe('a table in the file view', () => {
  it('says how many rows it shows when the file holds more', () => {
    show(schedule(1200))
    expect(screen.getAllByRole('row')).toHaveLength(500)
    expect(screen.getByText(/first 500 rows/)).toBeInTheDocument()
  })

  it('says it once, though the text itself was cut too', () => {
    show(schedule(1200), true)
    expect(screen.getByText(/first 500 rows/)).toBeInTheDocument()
    expect(screen.queryByText('Only the beginning')).not.toBeInTheDocument()
  })

  it('says nothing when every row is there', () => {
    show(schedule(499))
    expect(screen.getAllByRole('row')).toHaveLength(500)
    expect(screen.queryByText(/rows/)).not.toBeInTheDocument()
  })

  it('says that the text was cut when the rows of it all fit', () => {
    show(schedule(3), true)
    expect(screen.getByText('Only the beginning')).toBeInTheDocument()
  })
})
