import { installLayoutObservers } from '@/test-utils/layout-observers'
import { FAKE_FRAME_WIDTH, fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect, beforeEach, afterEach } from 'vitest'
import { buildCitationModel, type CitationRef } from '../lib/citations'
import type { CitationSource } from '../types'
import { SourcePreviewChip } from './SourcePreview'
import { resetSourcePreviewIndexCache } from './source-preview/source-preview-index'

const pdf = vi.hoisted((): FakePdfState => ({ fail: false, pages: [], destroyed: 0 }))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(pdf))

const startDocumentDownload = vi.fn(async (_id: string, _filename: string) => true)
vi.mock('@/lib/documents/download', () => ({
  startDocumentDownload: (id: string, filename: string) => startDocumentDownload(id, filename),
}))

vi.mock('../store', () => ({
  useChatStore: (
    selector: (s: {
      projectId: string | null
      currentConversation: { id: string } | null
    }) => unknown
  ) => selector({ projectId: 'project-1', currentConversation: { id: 'conv-1' } }),
}))

const jsonResponse = (data: unknown) => ({ ok: true, json: async () => data })

interface Row {
  id: string
  filename: string
  contentType: string | null
}

const PROJECT_ROWS: Row[] = [
  { id: 'doc-1', filename: 'Brandschutzkonzept.pdf', contentType: 'application/pdf' },
  {
    id: 'doc-word',
    filename: 'Raumprogramm.docx',
    contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  { id: 'doc-sheet', filename: 'Kostenschaetzung.xlsx', contentType: null },
  { id: 'doc-deck', filename: 'Entwurf.pptx', contentType: null },
  { id: 'doc-gateway', filename: 'Statik.pdf', contentType: 'application/pdf' },
]

const OFFICE_SHELF_ROWS: Row[] = [
  { id: 'archiv-1', filename: 'Bueroe_Detail_Attika.pdf', contentType: 'application/pdf' },
]

const byName = (rows: Row[], init?: RequestInit) => {
  const names = (JSON.parse(String(init?.body)) as { names: string[] }).names.map((name) =>
    name.toLowerCase()
  )
  return jsonResponse({
    documents: rows
      .filter((row) => names.includes(row.filename.toLowerCase()))
      .map((row) => ({ ...row, createdAt: '2026-01-01T00:00:00.000Z' })),
  })
}

const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input)
  if (url === '/api/documents/by-name') {
    const office = (JSON.parse(String(init?.body)) as { scope?: string }).scope === 'office_shelf'
    return Promise.resolve(byName(office ? OFFICE_SHELF_ROWS : PROJECT_ROWS, init))
  }
  if (url === '/api/documents/doc-sheet/preview') {
    return Promise.resolve({ ok: false, status: 415, json: async () => ({}) })
  }
  if (url === '/api/documents/doc-deck/preview') {
    return Promise.resolve({
      ok: false,
      status: 502,
      json: async () => ({ code: 'RENDITION_FAILED' }),
    })
  }
  if (url === '/api/documents/doc-gateway/preview') {
    return Promise.resolve({ ok: false, status: 502, json: async () => ({}) })
  }
  if (url === '/api/documents/doc-word/preview') {
    return Promise.resolve(
      jsonResponse({
        url: 'https://storage.example/_render.pdf',
        contentType: 'application/pdf',
        rendition: true,
      })
    )
  }
  if (url === '/api/knowledge-base') {
    return Promise.resolve(
      jsonResponse({
        files: [{ fileName: 'oib-rl_2.pdf', state: 'ingested' }],
      })
    )
  }
  if (url === '/api/session/documents?conversationId=conv-1') {
    return Promise.resolve(
      jsonResponse({
        documents: [
          { id: 'sess-1', filename: 'Brandschutzkonzept.pdf', contentType: 'application/pdf' },
        ],
        collectionName: 's_conv-1',
      })
    )
  }
  if (
    url === '/api/documents/doc-1/preview' ||
    url === '/api/documents/sess-1/preview' ||
    url === '/api/documents/archiv-1/preview'
  ) {
    return Promise.resolve(jsonResponse({ url: 'https://storage.example/presigned.pdf' }))
  }
  return Promise.resolve({ ok: false, json: async () => ({}) })
})

const citation = (overrides: Partial<CitationSource>): CitationSource => ({
  id: 'c-1',
  url: '',
  content: '',
  timestamp: new Date('2026-07-17T10:00:00Z'),
  ...overrides,
})

const ref = (overrides: Partial<CitationSource>): CitationRef => {
  const [document] = buildCitationModel({ citations: [citation(overrides)] })
  if (!document) throw new Error('fixture produced no document')
  return { document, locus: document.loci[0] }
}

describe('SourcePreviewChip', () => {
  beforeEach(() => {
    resetSourcePreviewIndexCache()
    fetchMock.mockClear()
    startDocumentDownload.mockClear()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('web/RIS citations keep linking out and trigger no index fetch', () => {
    render(
      <SourcePreviewChip
        citation={ref({ kind: 'web', origin: 'web', url: 'https://example.com/article' })}
      />
    )

    const link = screen.getByRole('link')
    expect(link).toHaveAttribute('href', 'https://example.com/article')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('a web source peek names the site it links to', async () => {
    const user = userEvent.setup()
    render(
      <SourcePreviewChip
        citation={ref({
          kind: 'web',
          origin: 'web',
          title: 'Eisstockschießen Wien',
          url: 'https://topwien.at/aktivitaeten/eisstockschiessen-wien',
          laneLabel: 'Web',
        })}
      />
    )

    await user.hover(screen.getByRole('button', { name: /Preview source/ }))

    expect(await screen.findByRole('link', { name: /Open on topwien\.at/ })).toHaveAttribute(
      'href',
      'https://topwien.at/aktivitaeten/eisstockschiessen-wien'
    )
  })

  test('a RIS source peeks its bindingness and opens in the app, never as a bare link', async () => {
    const user = userEvent.setup()
    render(
      <SourcePreviewChip
        citation={ref({
          title: 'WBTV',
          kind: 'building_law',
          lane: 'building_law_state',
          origin: 'ris',
          url: 'https://www.ris.bka.gv.at/x',
          laneLabel: 'Landesrecht',
          line: { site_name: 'RIS' },
          bindingNote: 'Macht die OIB-Richtlinien in Wien verbindlich.',
        })}
      />
    )

    expect(screen.queryByRole('link')).toBeNull()
    const chip = screen.getByRole('button', { name: 'Preview source: WBTV' })
    await user.hover(chip)

    expect(await screen.findByText('Binding effect')).toBeInTheDocument()
    expect(screen.getByText('Macht die OIB-Richtlinien in Wien verbindlich.')).toBeInTheDocument()
    expect(screen.getByText('Landesrecht')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open in RIS' })).toHaveAttribute(
      'href',
      'https://www.ris.bka.gv.at/x'
    )
    expect(screen.getByText('Open at this passage')).toBeInTheDocument()
  })

  test('a KB citation resolving to a project document opens the document dialog', async () => {
    const user = userEvent.setup()
    render(
      <SourcePreviewChip
        citation={ref({
          content: '[KB] Brandschutzkonzept.pdf, p.3',
          citationKey: 'Brandschutzkonzept.pdf, p.3',
          fileName: 'Brandschutzkonzept.pdf',
          collection: 'proj_1',
          kind: 'project',
          page: 3,
        })}
      />
    )

    const chip = await screen.findByRole('button', {
      name: 'Preview source: Brandschutzkonzept',
    })
    await user.click(chip)

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'Brandschutzkonzept' })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/documents/doc-1/preview')
    const byNameCall = fetchMock.mock.calls.find(([url]) => String(url) === '/api/documents/by-name')
    expect(JSON.parse(String(byNameCall?.[1]?.body))).toEqual({
      projectId: 'project-1',
      names: ['Brandschutzkonzept.pdf'],
    })
    expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith('/api/documents?'))).toBe(false)
  })

  test('a chip resolving its document stays focused and busy, never disabled, and ignores a second press', async () => {
    let release: () => void = () => {}
    const routed = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((input, init) =>
      String(input) === '/api/documents/doc-1/preview'
        ? new Promise((resolve) => {
            release = () => resolve(jsonResponse({ url: 'https://storage.example/presigned.pdf' }))
          })
        : routed(input, init)
    )
    try {
      const user = userEvent.setup()
      render(
        <SourcePreviewChip
          citation={ref({
            content: '[KB] Brandschutzkonzept.pdf, p.3',
            fileName: 'Brandschutzkonzept.pdf',
            collection: 'proj_1',
            kind: 'project',
            page: 3,
          })}
        />
      )
      const chip = await screen.findByRole('button', { name: 'Preview source: Brandschutzkonzept' })
      expect(chip).not.toHaveAttribute('title')

      await user.click(chip)
      expect(chip).not.toBeDisabled()
      expect(chip).toHaveAttribute('aria-busy', 'true')
      expect(chip).toHaveFocus()
      await user.click(chip)
      const presigns = fetchMock.mock.calls.filter(([url]) => String(url) === '/api/documents/doc-1/preview')
      expect(presigns).toHaveLength(1)

      release()
      expect(await screen.findByRole('dialog')).toBeInTheDocument()
    } finally {
      fetchMock.mockImplementation(routed)
    }
  })

  test('an office citation opens its PDF rendition and keeps the original downloadable', async () => {
    const user = userEvent.setup()
    render(
      <SourcePreviewChip
        citation={ref({
          content: '[KB] Raumprogramm.docx',
          fileName: 'Raumprogramm.docx',
          collection: 'proj_1',
          kind: 'project',
        })}
      />
    )

    await user.click(await screen.findByRole('button', { name: 'Preview source: Raumprogramm' }))

    const dialog = await screen.findByRole('dialog')
    expect(fetchMock).toHaveBeenCalledWith('/api/documents/doc-word/preview')
    expect(dialog).toHaveAccessibleDescription('PDF preview of the original')
    await user.click(within(dialog).getByRole('button', { name: 'Actions for “Raumprogramm”' }))
    await user.click(await screen.findByRole('menuitem', { name: /Download original/ }))
    expect(startDocumentDownload).toHaveBeenCalledWith('doc-word', 'Raumprogramm.docx')
  })

  test.each([
    ['disabled (415)', 'Kostenschaetzung.xlsx', 'doc-sheet', 'Kostenschaetzung'],
    ['failed (502)', 'Entwurf.pptx', 'doc-deck', 'Entwurf'],
  ])(
    'an office citation whose rendition is %s falls back to the download',
    async (_case, fileName, id, title) => {
      const user = userEvent.setup()
      render(
        <SourcePreviewChip
          citation={ref({
            content: `[KB] ${fileName}`,
            fileName,
            collection: 'proj_1',
            kind: 'project',
          })}
        />
      )

      await user.click(await screen.findByRole('button', { name: `Preview source: ${title}` }))

      expect(fetchMock).toHaveBeenCalledWith(`/api/documents/${id}/preview`)
      await vi.waitFor(() => expect(startDocumentDownload).toHaveBeenCalledWith(id, fileName))
      expect(screen.queryByRole('dialog')).toBeNull()

      await user.hover(screen.getByRole('button', { name: `Preview source: ${title}` }))
      expect(await screen.findByText('Download document')).toBeInTheDocument()
    }
  )

  test('a 502 on an ordinary PDF citation is a failure, not a silent download', async () => {
    const user = userEvent.setup()
    render(
      <SourcePreviewChip
        citation={ref({
          content: '[KB] Statik.pdf, p.1',
          fileName: 'Statik.pdf',
          collection: 'proj_1',
          kind: 'project',
          page: 1,
        })}
      />
    )

    await user.click(await screen.findByRole('button', { name: 'Preview source: Statik' }))

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/documents/doc-gateway/preview'))
    expect(startDocumentDownload).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.hover(screen.getByRole('button', { name: 'Preview source: Statik' }))
    expect(screen.queryByText('Download document')).toBeNull()
  })

  test('a citation resolving to an org office shelf document opens it too', async () => {
    const user = userEvent.setup()
    render(
      <SourcePreviewChip
        citation={ref({
          content: '[KB] Bueroe_Detail_Attika.pdf, p.2',
          citationKey: 'Bueroe_Detail_Attika.pdf, p.2',
          fileName: 'Bueroe_Detail_Attika.pdf',
          collection: 'archiv_1',
          kind: 'office',
          lane: 'office',
          page: 2,
        })}
      />
    )

    const chip = await screen.findByRole('button', {
      name: 'Preview source: Bueroe Detail Attika',
    })
    await user.click(chip)

    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/documents/archiv-1/preview')
  })

  test('a citation on the session shelf opens THIS chat’s attachment, not the project copy', async () => {
    const user = userEvent.setup()
    render(
      <SourcePreviewChip
        citation={ref({
          content: '[KB] Brandschutzkonzept.pdf, p.3',
          citationKey: 'Brandschutzkonzept.pdf, p.3',
          fileName: 'Brandschutzkonzept.pdf',
          collection: 's_conv-1',
          shelf: 'session',
          kind: 'project',
          page: 3,
        })}
      />
    )

    await user.click(
      await screen.findByRole('button', { name: 'Preview source: Brandschutzkonzept' })
    )

    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/session/documents?conversationId=conv-1'
    )
    expect(fetchMock).toHaveBeenCalledWith('/api/documents/sess-1/preview')
    expect(fetchMock).not.toHaveBeenCalledWith('/api/documents/doc-1/preview')
  })

  test('an unresolvable KB citation with a passage opens an info popover — no viewer', async () => {
    const user = userEvent.setup()
    render(
      <SourcePreviewChip
        citation={ref({
          content: '[KB] unbekannt.pdf\nZitierter Absatz.',
          citationKey: 'unbekannt.pdf',
          fileName: 'unbekannt.pdf',
          kind: 'project',
        })}
      />
    )

    await user.click(await screen.findByRole('button', { name: 'Preview source: Unbekannt' }))

    expect(await screen.findByText('Cited passage')).toBeInTheDocument()
    expect(screen.getByText('Zitierter Absatz.')).toBeInTheDocument()
    expect(document.querySelector('iframe')).toBeNull()
  })

  test('a lane that says the same as the kind is said once', async () => {
    const user = userEvent.setup()
    render(
      <SourcePreviewChip
        citation={ref({
          content: '[KB] unbekannt.pdf\nZitierter Absatz.',
          citationKey: 'unbekannt.pdf',
          fileName: 'unbekannt.pdf',
          kind: 'project',
          laneLabel: 'Project knowledge',
        })}
      />
    )

    await user.click(await screen.findByRole('button', { name: 'Preview source: Unbekannt' }))

    expect(await screen.findAllByText('Project knowledge')).toHaveLength(1)
  })

  test('names the kind as a label in the source’s colour, not a pill that reads as a filter', async () => {
    const user = userEvent.setup()
    render(
      <SourcePreviewChip
        citation={ref({
          content: '[KB] unbekannt.pdf\nZitierter Absatz.',
          citationKey: 'unbekannt.pdf',
          fileName: 'unbekannt.pdf',
          kind: 'project',
        })}
      />
    )

    await user.click(await screen.findByRole('button', { name: 'Preview source: Unbekannt' }))

    const kind = (await screen.findByText('Project knowledge')).closest('[data-source-signal-label]')
    expect(kind).not.toBeNull()
    expect(kind?.className).not.toMatch(/\brounded-full\b|\bborder\b/)
  })

  test('a reading of a drawing shows as read off, in words, never with its confidence or kind', async () => {
    const user = userEvent.setup()
    render(
      <SourcePreviewChip
        citation={ref({
          content:
            '[KB] unbekannt.pdf\nGelesen: 0,80 (dimension, high)\nSummary: An der Türöffnung ist die Maßzahl 0,80 angegeben.',
          citationKey: 'unbekannt.pdf',
          fileName: 'unbekannt.pdf',
          kind: 'project',
        })}
      />
    )

    await user.click(await screen.findByRole('button', { name: 'Preview source: Unbekannt' }))

    expect(await screen.findByText('Read off, not measured')).toBeInTheDocument()
    expect(screen.getByText('An der Türöffnung ist die Maßzahl 0,80 angegeben.')).toBeInTheDocument()
    expect(screen.queryByText(/Gelesen:|Summary:|dimension|high/)).toBeNull()
  })

  test('the popover names the canonical kind, not the coarser origin token', async () => {
    const user = userEvent.setup()
    render(
      <SourcePreviewChip
        citation={ref({
          kind: 'building_law',
          content: '[KB] wr_bauordnung.pdf\n§ 119.',
          citationKey: 'wr_bauordnung.pdf',
          fileName: 'wr_bauordnung.pdf',
        })}
      />
    )

    await user.click(await screen.findByRole('button', { name: 'Preview source: Wr bauordnung' }))

    expect(await screen.findByText('Building law & guidelines')).toBeInTheDocument()
    expect(screen.queryByText('Project knowledge')).toBeNull()
  })
})

describe('a document read at several pages', () => {
  const restoreObservers = { current: () => {} }

  beforeEach(() => {
    resetSourcePreviewIndexCache()
    fetchMock.mockClear()
    vi.stubGlobal('fetch', fetchMock)
    pdf.pages = Array.from({ length: 14 }, () => ({ items: [] }))
    restoreObservers.current = installLayoutObservers({ frameWidth: FAKE_FRAME_WIDTH })
  })

  afterEach(() => {
    restoreObservers.current()
    vi.unstubAllGlobals()
  })

  const readAtSeveralPages = () =>
    buildCitationModel({
      citations: [
        citation({
          content: '[KB] Brandschutzkonzept.pdf, p.9',
          citationKey: 'Brandschutzkonzept.pdf, p.9',
          fileName: 'Brandschutzkonzept.pdf',
          collection: 'proj_1',
          kind: 'project',
          page: 9,
          number: 2,
          isCited: true,
        }),
        citation({
          id: 'c-2',
          content: '[KB] Brandschutzkonzept.pdf, p.3\nFluchtwege sind freizuhalten.',
          citationKey: 'Brandschutzkonzept.pdf, p.3',
          fileName: 'Brandschutzkonzept.pdf',
          collection: 'proj_1',
          kind: 'project',
          page: 3,
          number: 1,
          isCited: true,
        }),
        citation({
          id: 'c-3',
          content: '[KB] Brandschutzkonzept.pdf, p.14',
          citationKey: 'Brandschutzkonzept.pdf, p.14',
          fileName: 'Brandschutzkonzept.pdf',
          collection: 'proj_1',
          kind: 'project',
          page: 14,
          isCited: false,
        }),
      ],
    })

  const openDocument = async (user: ReturnType<typeof userEvent.setup>) => {
    const [document] = readAtSeveralPages()
    render(<SourcePreviewChip citation={{ document: document! }} />)
    await user.click(
      await screen.findByRole('button', { name: 'Preview source: Brandschutzkonzept' })
    )
    return within(await screen.findByRole('dialog'))
  }

  const openPassages = async (user: ReturnType<typeof userEvent.setup>) => {
    const dialog = await openDocument(user)
    await user.click(await dialog.findByRole('button', { name: 'Passage 1 of 3' }))
    return dialog.getByRole('navigation', { name: /passages in this document/i })
  }

  test('the document opens at the first passage, and the next one is one press away', async () => {
    const user = userEvent.setup()
    const dialog = await openDocument(user)
    expect(dialog.queryByRole('navigation', { name: /passages in this document/i })).toBeNull()
    expect(await dialog.findByRole('button', { name: 'Previous passage' })).toBeDisabled()

    await user.click(dialog.getByRole('button', { name: 'Next passage' }))
    await user.click(dialog.getByRole('button', { name: 'Next passage' }))
    expect(dialog.getByRole('button', { name: 'Next passage' })).toBeDisabled()
    await user.click(dialog.getByRole('button', { name: 'Passage 3 of 3' }))

    const list = dialog.getByRole('navigation', { name: /passages in this document/i })
    const entries = within(list).getAllByRole('listitem')
    expect(entries.map((entry) => entry.textContent)).toEqual([
      '[1]p. 3Fluchtwege sind freizuhalten.',
      '[2]p. 9',
      'Readp. 14',
    ])
    expect(within(entries[2]!).getByRole('button')).toHaveAttribute('aria-current', 'true')

    await user.click(within(entries[1]!).getByRole('button'))
    expect(within(entries[1]!).getByRole('button')).toHaveAttribute('aria-current', 'true')
    expect(dialog.getByRole('button', { name: 'Passage 2 of 3' })).toHaveAttribute('aria-expanded', 'true')
  })

  test('the arrow keys read straight through, and stop at the ends', async () => {
    const user = userEvent.setup()
    const list = await openPassages(user)
    const current = () =>
      within(list)
        .getAllByRole('listitem')
        .findIndex((entry) => within(entry).getByRole('button').getAttribute('aria-current'))

    within(list).getAllByRole('button')[0]!.focus()
    expect(current()).toBe(0)
    await user.keyboard('{ArrowUp}')
    expect(current()).toBe(0)

    await user.keyboard('{ArrowDown}{ArrowDown}')
    expect(current()).toBe(2)
    await user.keyboard('{ArrowDown}')
    expect(current()).toBe(2)

    await user.keyboard('{ArrowUp}')
    expect(current()).toBe(1)
  })

  test('a document read at ONE page shows that passage alone, with nothing to step through', async () => {
    const user = userEvent.setup()
    const [document] = buildCitationModel({
      citations: [
        citation({
          content: '[KB] Brandschutzkonzept.pdf, p.3\nFluchtwege sind freizuhalten.',
          citationKey: 'Brandschutzkonzept.pdf, p.3',
          fileName: 'Brandschutzkonzept.pdf',
          collection: 'proj_1',
          kind: 'project',
          page: 3,
          number: 1,
          isCited: true,
        }),
      ],
    })

    render(<SourcePreviewChip citation={{ document: document! }} />)
    await user.click(
      await screen.findByRole('button', { name: 'Preview source: Brandschutzkonzept' })
    )

    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.queryByTestId('citation-loci-toggle')).toBeNull()
    expect(dialog.queryByRole('button', { name: 'Next passage' })).toBeNull()
    expect(dialog.queryByRole('navigation', { name: /passages in this document/i })).toBeNull()
  })
})

describe('a source from another project (ADR-0094)', () => {
  const traufe = {
    kind: 'project' as const,
    content: '[KB] Detail Traufe.pdf (Wohnbau Graz), p.3\nDie Traufe ist hinterlüftet ausgeführt.',
    citationKey: 'Detail Traufe.pdf (Wohnbau Graz), p.3',
    fileName: 'Detail Traufe.pdf',
  }

  test('its popover says Precedent, where a file of the chat’s own project says Project knowledge', async () => {
    const user = userEvent.setup()
    render(
      <SourcePreviewChip
        citation={ref({ ...traufe, project: { id: 'project-9', name: 'Wohnbau Graz', status: 'closed' } })}
      />
    )

    await user.click(await screen.findByRole('button', { name: /Preview source/ }))

    expect(await screen.findByText('Precedent')).toBeInTheDocument()
    expect(screen.queryByText('Project knowledge')).toBeNull()
  })

  test('a file named with the chat’s own project is still its own, and says Project knowledge', async () => {
    const user = userEvent.setup()
    render(
      <SourcePreviewChip
        citation={ref({ ...traufe, project: { id: 'project-1', name: 'Seestadt D12', status: 'active' } })}
      />
    )

    await user.click(await screen.findByRole('button', { name: /Preview source/ }))

    expect(await screen.findByText('Project knowledge')).toBeInTheDocument()
    expect(screen.queryByText('Precedent')).toBeNull()
  })
})
