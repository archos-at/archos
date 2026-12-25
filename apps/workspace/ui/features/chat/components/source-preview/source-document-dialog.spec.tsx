import { render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { WhileOpen } from '@/components/ui/while-open'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { buildCitationModel, type CitationRef } from '../../lib/citations'
import { SourceDocumentDialog } from './source-document-dialog'
import { loadSourcePreviewIndex, resetSourcePreviewIndexCache } from './source-preview-index'

const pdf = vi.hoisted((): FakePdfState => ({ fail: false, pages: [{ items: [] }], destroyed: 0 }))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(pdf))

const OIB = 'oib-rl_2.pdf'
const [document] = buildCitationModel({
  citations: [
    {
      id: 'c1',
      content: `[KB] ${OIB}, p.1`,
      citationKey: `${OIB}, p.1`,
      fileName: OIB,
      collection: 'base_corpus',
      title: 'OIB-Richtlinie 2',
      origin: 'kb',
      kind: 'building_law',
      lane: 'building_law_oib',
      page: 1,
      number: 1,
      isCited: true,
      timestamp: new Date('2026-07-28T12:00:00Z'),
    },
  ],
})
const citation: CitationRef = { document: document!, locus: document!.loci[0] }

const shelf = { ok: true, json: async () => ({ files: [{ fileName: OIB, state: 'ingested' }] }) }

const Opener = () => {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        open source
      </button>
      <WhileOpen value={open}>
        {(_, stands) => <SourceDocumentDialog open={stands} citation={citation} onClose={() => setOpen(false)} />}
      </WhileOpen>
    </>
  )
}

beforeEach(() => {
  installLayoutObservers({ frameWidth: 200 })
  resetSourcePreviewIndexCache()
  vi.stubGlobal('fetch', vi.fn(async () => shelf))
})

describe('a cited law document', () => {
  test('opens again after it was closed', async () => {
    const user = userEvent.setup()
    render(<Opener />)

    await user.click(screen.getByRole('button', { name: 'open source' }))
    await screen.findByTestId('pdf-viewer-dialog')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByTestId('pdf-viewer-dialog')).toBeNull())

    await user.click(screen.getByRole('button', { name: 'open source' }))
    expect(await screen.findByTestId('pdf-viewer-dialog')).toBeInTheDocument()
  })
})

describe('the knowledge shelf', () => {
  test('is read again after a read that failed', async () => {
    const answers = [{ ok: false, status: 502, json: async () => ({}) }, shelf]
    vi.stubGlobal('fetch', vi.fn(async () => answers.shift()!))
    const cited = { fileName: null, storedDocumentId: null }

    expect((await loadSourcePreviewIndex(null, null, cited)).baseCorpusFiles).toEqual([])
    expect((await loadSourcePreviewIndex(null, null, cited)).baseCorpusFiles).toEqual([OIB])
  })
})
