// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
import { render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { storedSteps } from '@/test-utils/wire-v2-steps'
import { createViewerActionRunner } from '@/features/documents/lib/viewer-action-runner'
import { useFilePreviewStore } from '@/features/documents/stores/file-preview-store'
import {
  registerViewerActionRunner,
  type ViewerActionCall,
  type ViewerActionOutcome,
} from '../../lib/viewer-actions'
import { documentLifecycleClient } from '@/lib/documents/lifecycle-client'
import { buildCitationModel, type CitationRef } from '../../lib/citations'
import { LookStepRows } from '../reasoning/LookStepRow'
import { DocumentPreviewChip } from './document-preview-chip'
import type { DocumentTarget } from './document-target'

const pdf = vi.hoisted((): FakePdfState => ({ fail: false, pages: [{ items: [] }, { items: [] }], destroyed: 0 }))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(pdf))

const look = (extra: Record<string, unknown> = {}) => ({
  id: 'look:1',
  kind: 'look',
  document_name: 'Grundriss EG.pdf',
  document_id: '00000000-0000-4000-8000-0000000000c1',
  page: 2,
  region: [0.62, 0.04, 0.34, 0.22],
  where: 'oben rechts',
  question: 'Maßstab?',
  reading: 'M 1:100',
  ...extra,
})

const stored: DocumentTarget = {
  kind: 'document',
  title: 'Grundriss EG',
  fileName: 'Grundriss EG.pdf',
  page: 3,
  snippet: 'Fluchtweg ins Freie',
  document: { type: 'stored', id: 'doc-7', filename: 'Grundriss EG.pdf', contentType: 'application/pdf', shelf: 'project' },
}

const shown: ViewerActionOutcome = { outcome: 'shown', where: 'beside', undo: () => true }

let ran: ViewerActionCall[] = []
let release = () => {}
let restoreLayout = () => {}
beforeEach(() => {
  ran = []
  restoreLayout = installLayoutObservers({ frameWidth: 200 })
  release = registerViewerActionRunner({
    hasRoom: () => true,
    run: async (call) => {
      ran.push(call)
      return shown
    },
  })
})
afterEach(() => {
  release()
  restoreLayout()
  vi.restoreAllMocks()
})

describe('a source opens in the one view, not in a second viewer', () => {
  test('a look crop on a project document opens the view at its page and region', async () => {
    const user = userEvent.setup()
    render(<LookStepRows steps={storedSteps([look()])} />)
    const row = within(screen.getByTestId('look-step-rows')).getByTestId('work-row')
    await user.click(within(row).getByRole('button', { name: 'Open Grundriss EG at p. 2' }))

    await waitFor(() => expect(ran).toHaveLength(1))
    expect(ran[0]).toMatchObject({
      tool_call_name: 'highlight_region',
      args: { document_id: '00000000-0000-4000-8000-0000000000c1', page: 2 },
    })
    expect(ran[0]!.args.region?.map((share) => Math.round(share * 100) / 100)).toEqual([0.62, 0.04, 0.34, 0.22])
    expect(screen.queryByTestId('pdf-viewer-dialog')).toBeNull()
  })

  test('a law text of the base knowledge keeps its reader, since the view reads only documents of the office', async () => {
    const user = userEvent.setup()
    render(<LookStepRows steps={storedSteps([look({ document_name: 'OIB-RL 3.pdf', document_id: null, shelf: 'base' })])} />)
    const row = within(screen.getByTestId('look-step-rows')).getByTestId('work-row')
    await user.click(within(row).getByRole('button', { name: /^Open OIB-RL 3/ }))

    expect(await screen.findByTestId('pdf-viewer-dialog')).toBeInTheDocument()
    expect(ran).toEqual([])
  })

  test('a look crop on an attachment in this chat opens in the reader, since the document read finds it on no shelf', async () => {
    release()
    const read = vi.fn(async () => new Response(null, { status: 404 }))
    release = registerViewerActionRunner(
      createViewerActionRunner({
        hasRoom: () => true,
        openCompare: vi.fn(),
        closeCompare: vi.fn(() => true),
        navigate: vi.fn(),
        currentHref: () => '/app/projects/proj-1/chat',
        fetcher: read as unknown as typeof fetch,
      }),
    )
    const user = userEvent.setup()
    render(<LookStepRows steps={storedSteps([look()])} />)
    const row = within(screen.getByTestId('look-step-rows')).getByTestId('work-row')
    await user.click(within(row).getByRole('button', { name: 'Open Grundriss EG at p. 2' }))

    expect(await screen.findByTestId('pdf-viewer-dialog')).toBeInTheDocument()
    expect(read).toHaveBeenCalledWith(`/api/documents/${look().document_id}`, expect.anything())
    expect(useFilePreviewStore.getState().file).toBeNull()
  })

  test('a citation of a project document opens the view at the cited passage', async () => {
    const user = userEvent.setup()
    render(<DocumentPreviewChip target={stored} signal="project" label="Grundriss EG" />)
    await user.click(screen.getByRole('button', { name: /Grundriss EG/ }))

    await waitFor(() => expect(ran).toHaveLength(1))
    expect(ran[0]).toMatchObject({
      tool_call_name: 'highlight_passage',
      args: { document_id: 'doc-7', page: 3, passage: 'Fluchtweg ins Freie' },
    })
    expect(screen.queryByTestId('pdf-viewer-dialog')).toBeNull()
  })

  test('a source the reader may not open is refused in the view, and the reader shows nothing of it either', async () => {
    release()
    release = registerViewerActionRunner({
      hasRoom: () => true,
      run: async (call) => {
        ran.push(call)
        return { outcome: 'refused', reason: 'unavailable' }
      },
    })
    const asked = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 403 }))
    const user = userEvent.setup()
    render(<DocumentPreviewChip target={stored} signal="project" label="Grundriss EG" />)
    await user.click(screen.getByRole('button', { name: /Grundriss EG/ }))

    await waitFor(() => expect(asked).toHaveBeenCalledWith('/api/documents/doc-7/preview'))
    await waitFor(() => expect(screen.getByRole('button', { name: /Grundriss EG/ })).not.toHaveAttribute('aria-busy'))
    expect(ran).toHaveLength(1)
    expect(screen.queryByTestId('pdf-viewer-dialog')).toBeNull()
    expect(screen.queryByTestId('pdf-scroll')).toBeNull()
  })

  test('where no view is hosted, the source still opens in the reader', async () => {
    release()
    const user = userEvent.setup()
    render(<LookStepRows steps={storedSteps([look()])} />)
    const row = within(screen.getByTestId('look-step-rows')).getByTestId('work-row')
    await user.click(within(row).getByRole('button', { name: 'Open Grundriss EG at p. 2' }))

    expect(await screen.findByTestId('pdf-viewer-dialog')).toBeInTheDocument()
  })
})

describe('a cited Markdown page opens like a PDF does', () => {
  const page: DocumentTarget = {
    kind: 'document',
    title: 'Baubesprechung',
    fileName: 'Baubesprechung.md',
    snippet: '**Frist** am 3. Mai',
    document: { type: 'stored', id: 'page-1', filename: 'Baubesprechung.md', contentType: 'text/markdown', shelf: 'project' },
  }
  const attached: DocumentTarget = { ...page, document: { type: 'stored', id: 'page-1', filename: 'Baubesprechung.md', contentType: 'text/markdown', shelf: 'session' } }
  const text = { text: '# Baubesprechung\n\nDie **Frist** am 3. Mai gilt.', truncated: false }
  const answersWith = (body: unknown, status = 200) =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }))
  const press = async (target: DocumentTarget, citation?: CitationRef) => {
    const user = userEvent.setup()
    render(<DocumentPreviewChip target={target} citation={citation} signal="project" label={target.title} />)
    await user.click(screen.getByRole('button', { name: new RegExp(target.title) }))
    return user
  }

  test('in the view beside the chat, at the cited words and on no page', async () => {
    release()
    const row = { id: 'page-1', filename: 'Baubesprechung.md', contentType: 'text/markdown', fileSize: 10, status: 'completed', createdAt: '2026-10-01T00:00:00.000Z', projectId: 'proj-1' }
    release = registerViewerActionRunner(
      createViewerActionRunner({
        hasRoom: () => true,
        openCompare: vi.fn(),
        closeCompare: vi.fn(() => true),
        navigate: vi.fn(),
        currentHref: () => '/app/projects/proj-1/chat',
        fetcher: (async () => new Response(JSON.stringify({ document: row }))) as unknown as typeof fetch,
      }),
    )
    await press(page)

    await waitFor(() => expect(useFilePreviewStore.getState().file?.id).toBe('page-1'))
    const { mode, viewerTarget } = useFilePreviewStore.getState()
    expect(mode).toBe('peek')
    expect(viewerTarget).toEqual({ fileId: 'page-1', page: null, passage: '**Frist** am 3. Mai', regions: null, key: expect.stringMatching(/^cite_/) })
    useFilePreviewStore.getState().close()
  })

  test('as it is now when an earlier version was cited, without waiting to learn which one', async () => {
    vi.spyOn(documentLifecycleClient, 'listVersions').mockReturnValue(new Promise(() => {}))
    const [document] = buildCitationModel({
      citations: [
        {
          id: 'c1',
          content: '',
          timestamp: new Date(0),
          fileName: 'Baubesprechung.md',
          title: 'Baubesprechung',
          kind: 'project',
          page: 2,
          number: 1,
          isCited: true,
          snippet: '**Frist** am 3. Mai',
          storedDocumentId: 'page-1',
          line: { version: { id: 'version-2', number: 2 } },
        },
      ],
    })
    await press(page, { document: document!, locus: document!.loci[0] })

    await waitFor(() => expect(ran).toHaveLength(1))
    expect(ran[0]).toMatchObject({ tool_call_name: 'highlight_passage', args: { document_id: 'page-1', page: null, passage: '**Frist** am 3. Mai' } })
  })

  test('as text, with the cited words in plain writing, where the chat holds it as an attachment', async () => {
    const asked = answersWith(text)
    const user = await press(attached)

    const dialog = await screen.findByTestId('citation-text-dialog')
    expect(asked).toHaveBeenCalledWith('/api/documents/page-1/text', undefined)
    expect(within(dialog).getByText('Frist am 3. Mai')).toBeInTheDocument()
    expect(await within(dialog).findByText(/gilt\./)).toBeInTheDocument()
    expect(ran).toEqual([])
    expect(screen.queryByTestId('pdf-viewer-dialog')).toBeNull()

    await user.click(within(dialog).getByTestId('citation-text-actions'))
    expect(await screen.findByTestId('citation-download-original')).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Open beside the chat' })).toBeNull()
  })

  test('as text where no view is hosted, and shuts again', async () => {
    release()
    answersWith(text)
    const user = await press(page)
    await user.click(within(await screen.findByTestId('citation-text-dialog')).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByTestId('citation-text-dialog')).toBeNull())
  })

  test('as text from the base knowledge', async () => {
    const asked = answersWith('# Leitfaden\n\nWortlaut des Leitfadens')
    await press({ ...page, title: 'Leitfaden', fileName: 'Leitfaden.md', document: { type: 'base', fileName: 'Leitfaden.md' } })
    expect(await within(await screen.findByTestId('citation-text-dialog')).findByText('Wortlaut des Leitfadens')).toBeInTheDocument()
    expect(asked).toHaveBeenCalledWith('/api/knowledge-base/documents/Leitfaden.md')
  })

  test('nowhere when the reader may not read it', async () => {
    answersWith({ error: 'forbidden' }, 403)
    await press(attached)
    await waitFor(() => expect(screen.getByRole('button', { name: /Baubesprechung/ })).not.toHaveAttribute('aria-busy'))
    expect(screen.queryByTestId('citation-text-dialog')).toBeNull()
    expect(screen.queryByTestId('pdf-viewer-dialog')).toBeNull()
  })
})
