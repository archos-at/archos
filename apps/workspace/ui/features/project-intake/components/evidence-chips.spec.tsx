import { render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetSourcePreviewIndexCache } from '@/features/chat/components/source-preview/source-preview-index'
import { setDocumentsByNameFetch } from '@/features/documents/lib/documents-by-name'
import { registerViewerActionRunner, type ViewerActionCall } from '@/features/chat/lib/viewer-actions'
import type { ProfileEvidence } from '@/lib/project-intake/types'
import { citationOfEvidence, EvidenceChips, EvidenceProjectContext } from './evidence-chips'

const viewer = vi.hoisted(() => vi.fn())
vi.mock('@/features/knowledge/components/pdf-viewer-dialog', () => ({
  PdfViewerDialog: (props: { open: boolean; fileName: string; page?: number | null; highlight?: string | null; highlightColor?: string }) => {
    viewer(props)
    return props.open ? <div role="dialog" aria-label="viewer" /> : null
  },
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

const QUOTE = 'Das Gebäude erhält nach der Aufstockung insgesamt sechs oberirdische Geschoße.'
const document: ProfileEvidence = { kind: 'document', fileName: 'Baubeschreibung.pdf', page: 3, quote: QUOTE }
const byName = vi.fn()

function ui(evidence: readonly ProfileEvidence[]) {
  return (
    <EvidenceProjectContext.Provider value="project-1">
      <EvidenceChips evidence={evidence} />
    </EvidenceProjectContext.Provider>
  )
}

describe('EvidenceChips', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetSourcePreviewIndexCache()
    byName.mockImplementation(async () =>
      new Response(
        JSON.stringify({
          documents: [
            { id: 'doc-1', filename: 'Baubeschreibung.pdf', createdAt: '2026-10-14T08:30:00.000Z', contentType: 'application/pdf' },
          ],
        }),
        { status: 200 }
      )
    )
    setDocumentsByNameFetch(async (path, init) => (path === '/api/documents/by-name' ? byName(path, init) : new Response('{"documents":[]}')))
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ url: 'https://files.example/doc-1' }), { status: 200 }))
    )
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    setDocumentsByNameFetch()
  })

  it('opens the document at its page with the quote marked, in the chat\'s viewer', async () => {
    render(ui([document]))

    await userEvent.click(await screen.findByRole('button', { name: /Baubeschreibung\.pdf, p\. 3/ }))

    await waitFor(() => expect(screen.getByRole('dialog', { name: 'viewer' })).toBeInTheDocument())
    expect(viewer).toHaveBeenLastCalledWith(
      expect.objectContaining({ open: true, fileName: 'Baubeschreibung.pdf', page: 3, highlight: QUOTE })
    )
    expect(JSON.parse(String(byName.mock.calls[0][1].body))).toEqual({ projectId: 'project-1', names: ['Baubeschreibung.pdf'] })
  })

  it('opens a text file at the quote and names no page of it', async () => {
    byName.mockImplementation(async () =>
      new Response(
        JSON.stringify({ documents: [{ id: 'doc-2', filename: 'Notiz.md', createdAt: '2026-10-14T08:30:00.000Z', contentType: 'text/markdown' }] }),
        { status: 200 }
      )
    )
    const opened: ViewerActionCall[] = []
    const release = registerViewerActionRunner({
      hasRoom: () => true,
      run: async (call) => {
        opened.push(call)
        return { outcome: 'shown', where: 'beside', undo: () => true }
      },
    })
    render(ui([{ kind: 'document', fileName: 'Notiz.md', page: 3, quote: '**Sechs** Geschoße' }]))

    await userEvent.click(await screen.findByRole('button', { name: /Notiz\.md/ }))

    await waitFor(() => expect(opened).toHaveLength(1))
    release()
    expect(opened[0]).toMatchObject({ tool_call_name: 'highlight_passage', args: { document_id: 'doc-2', page: null, passage: '**Sechs** Geschoße' } })
    expect(window.document.body.textContent).not.toMatch(/p\.\s*3/)
  })

  it('cites a project file at the page and passage, and a page-less one by its passage alone', () => {
    const withPage = citationOfEvidence(document as Extract<ProfileEvidence, { kind: 'document' }>)
    expect(withPage.document).toMatchObject({ kind: 'project', tint: 'project', shelf: 'project', fileName: 'Baubeschreibung.pdf' })
    expect(withPage.locus).toMatchObject({ page: 3, snippet: QUOTE, isCited: true })

    const noPage = citationOfEvidence({ kind: 'document', fileName: 'Wohnungsliste.xlsx', page: null, quote: 'Top 1 bis Top 14' })
    expect(noPage.locus?.page).toBeUndefined()
    expect(noPage.locus?.snippet).toBe('Top 1 bis Top 14')
  })
})
