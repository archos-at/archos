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

  test('a look crop on an attachment in this chat opens in the reader, since the document read names the chat as its shelf', async () => {
    release()
    const attachment = {
      id: look().document_id,
      filename: 'Grundriss EG.pdf',
      fileSize: 10,
      contentType: 'application/pdf',
      status: 'completed',
      createdAt: '2026-10-01T00:00:00.000Z',
      projectId: null,
      collectionName: 's_conv_1',
      revision: null,
    }
    const read = vi.fn(async () => new Response(JSON.stringify({ document: attachment }), { status: 200 }))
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
