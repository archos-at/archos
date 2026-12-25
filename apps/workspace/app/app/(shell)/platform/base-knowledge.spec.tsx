import { act, render, screen, waitFor } from '@/test-utils'
import { within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { toast } from 'sonner'
import { BaseKnowledge } from './base-knowledge'
import { MAX_POLLS, POLL_INTERVAL_MS } from '@/features/platform/components/knowledge-ingest-watch'
import type { KnowledgeBaseStatus } from '@/lib/knowledge/service'
import { PlatformAccessProvider } from '@/features/platform/platform-access'
import { platform as dePlatform } from '@/i18n/dictionaries/de/platform'
import { DOC_CLASS_LABELS } from '@/lib/knowledge/doc-class'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() },
}))

vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({
    fileUpload: {
      acceptedTypes: '.pdf,.zip',
      acceptedMimeTypes: ['application/pdf', 'application/zip'],
      maxTotalSizeMB: 100,
      maxFileSize: 100 * 1024 * 1024,
      maxTotalSize: 100 * 1024 * 1024,
      maxFileCount: 10,
    },
  }),
}))

vi.mock('@/features/knowledge/components/pdf-viewer-dialog', () => ({
  PdfViewerDialog: () => <div data-testid="pdf-viewer" />,
}))

function file(
  overrides: Partial<KnowledgeBaseStatus['files'][number]>
): KnowledgeBaseStatus['files'][number] {
  return {
    fileName: 'doc.pdf',
    state: 'ingested',
    sizeBytes: 1024,
    chunkCount: 4,
    ingestedSha256: null,
    currentSha256: null,
    countryId: null,
    ingestedAt: null,
    summary: null,
    docClass: 'other',
    docClassSuggestion: null,
    displayTitle: null,
    ...overrides,
  }
}

const STATUS: KnowledgeBaseStatus = {
  collectionName: 'oib',
  collectionExists: true,
  collectionUpdatedAt: null,
  summary: {
    totalFiles: 3,
    ingested: 3,
    stale: 0,
    pending: 0,
    failed: 0,
    removed: 0,
    inconsistent: 0,
    totalChunks: 12,
  },
  files: [
    file({ fileName: 'oib-richtlinie-2.pdf', docClass: 'oib_guideline' }),
    file({ fileName: 'oenorm-b-1600.pdf', docClass: 'external_standard' }),
    file({ fileName: 'sonstiges-notiz.pdf', docClass: 'other' }),
  ],
}

const MANY: KnowledgeBaseStatus = {
  ...STATUS,
  summary: { ...STATUS.summary, totalFiles: 14, ingested: 14, totalChunks: 56 },
  files: Array.from({ length: 14 }, (_, index) =>
    file({
      fileName: `base-${String(index + 1).padStart(2, '0')}.pdf`,
      docClass: index === 0 ? 'oib_guideline' : 'other',
    })
  ),
}

function jsonResponse(body: unknown, ok = true, statusCode = 200) {
  return { ok, status: statusCode, json: async () => body } as Response
}

async function openDetail(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole('button', { name: `Open details for ${name}` }))
  return screen.getByTestId('knowledge-detail')
}

async function pickMenu(user: ReturnType<typeof userEvent.setup>, name: RegExp) {
  await user.click(screen.getByRole('button', { name: 'More actions' }))
  await user.click(await screen.findByRole('menuitem', { name }))
}

const requestsTo = (spy: ReturnType<typeof vi.fn>, match: string, method?: string) =>
  spy.mock.calls.filter(
    ([url, init]) =>
      typeof url === 'string' &&
      url.includes(match) &&
      (method === undefined || (init as RequestInit | undefined)?.method === method)
  )

describe('BaseKnowledge', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
    vi.mocked(toast.error).mockClear()
    vi.mocked(toast.info).mockClear()
    vi.mocked(toast.success).mockClear()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  test('groups the files by the country of the record that names each, with its edition and change request', async () => {
    const placement = (corpusFile: string, countryId: string, released: boolean) => ({
      corpusFile,
      countryId,
      recordId: `manifestation:${corpusFile}`,
      editionId: 'edition:e',
      editionLabel: 'April 2019',
      workTitle: 'Brandschutz',
      released,
      changeRequestId: '0b8f6d2e-6a51-4d6c-9a0e-4b2f9f1c2d3e',
      changeRequestTitle: 'OIB 2019',
      changeRequestStatus: released ? 'published' : 'draft',
    })
    const texts = { texts: [placement('oib-richtlinie-2.pdf', 'AT', true), placement('oenorm-b-1600.pdf', 'DE', false)], nextCursor: null }
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => Promise.resolve(jsonResponse(url.startsWith('/api/platform/knowledge/texts') ? texts : STATUS)))
    )

    render(<BaseKnowledge />)

    const groups = await screen.findAllByTestId('corpus-group')
    expect(groups.map((group) => group.textContent)).toEqual([
      'Austria',
      'Germany',
      expect.stringContaining('Assigned to no country'),
    ])
    const rows = screen.getAllByRole('row').map((row) => row.textContent ?? '')
    const at = (text: string) => rows.findIndex((row) => row.includes(text))
    expect(at('Austria')).toBeLessThan(at('oib-richtlinie-2.pdf'))
    expect(at('oib-richtlinie-2.pdf')).toBeLessThan(at('Germany'))
    expect(at('Germany')).toBeLessThan(at('oenorm-b-1600.pdf'))
    expect(at('Assigned to no country')).toBeLessThan(at('sonstiges-notiz.pdf'))

    const released = within(screen.getAllByRole('row')[at('oib-richtlinie-2.pdf')]!).getByTestId('corpus-placement')
    expect(released).toHaveTextContent('Brandschutz · April 2019')
    expect(released).toHaveTextContent('released')
    expect(within(released).getByRole('link', { name: 'Request “OIB 2019”' })).toHaveAttribute(
      'href',
      '/app/platform/countries?request=0b8f6d2e-6a51-4d6c-9a0e-4b2f9f1c2d3e'
    )
    expect(within(screen.getAllByRole('row')[at('oenorm-b-1600.pdf')]!).getByTestId('corpus-placement')).toHaveTextContent('not released yet')
    expect(within(screen.getAllByRole('row')[at('sonstiges-notiz.pdf')]!).queryByTestId('corpus-placement')).toBeNull()
  })

  test('the binding-vs-other distinction survives in the type filter and the detail sheet', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(STATUS)))
    const user = userEvent.setup()

    render(<BaseKnowledge />)
    await screen.findByText('oib-richtlinie-2.pdf')

    await user.click(screen.getByRole('combobox', { name: 'Document type' }))
    await user.click(screen.getByRole('option', { name: 'Binding OIB foundations' }))

    await waitFor(() => expect(screen.queryByText('oenorm-b-1600.pdf')).not.toBeInTheDocument())
    expect(screen.getByText('oib-richtlinie-2.pdf')).toBeInTheDocument()

    const sheet = await openDetail(user, 'oib-richtlinie-2.pdf')
    expect(within(sheet).getByText('Binding')).toBeInTheDocument()
  })

  test('the Dokumentart dropdown in the detail sheet reflects the doc_class and PATCHes on change', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(STATUS))
    vi.stubGlobal('fetch', fetchSpy)
    const user = userEvent.setup()

    render(<BaseKnowledge />)
    const sheet = await openDetail(user, 'oenorm-b-1600.pdf')

    const trigger = within(sheet).getByRole('combobox', {
      name: /Document type for oenorm-b-1600\.pdf/i,
    })
    expect(trigger).toHaveTextContent('Standard (ÖNORM etc.)')

    await user.click(trigger)
    await user.click(screen.getByRole('option', { name: 'Law / building code' }))

    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(
          ([url, init]) =>
            typeof url === 'string' &&
            url.includes('/api/platform/knowledge/documents/oenorm-b-1600.pdf/doc-class') &&
            (init as RequestInit | undefined)?.method === 'PATCH'
        )
      ).toBe(true)
    })

    const patchCall = fetchSpy.mock.calls.find(
      ([url, init]) =>
        typeof url === 'string' &&
        url.includes('/doc-class') &&
        (init as RequestInit | undefined)?.method === 'PATCH'
    )
    expect(JSON.parse((patchCall![1] as RequestInit).body as string)).toEqual({
      doc_class: 'law',
    })
  })

  test('a Dokumentart read from the text is offered, and accepting it is the same PATCH', async () => {
    const suggested = file({
      fileName: 'BO_Wien_konsolidiert.pdf',
      docClass: 'other',
      docClassSuggestion: 'law',
    })
    const fetchSpy = vi
      .fn()
      .mockResolvedValue(jsonResponse({ ...STATUS, files: [...STATUS.files, suggested] }))
    vi.stubGlobal('fetch', fetchSpy)
    const user = userEvent.setup()

    render(<BaseKnowledge />)
    const sheet = await openDetail(user, 'BO_Wien_konsolidiert.pdf')

    expect(within(sheet).getByText('Read from the text: Law / building code')).toBeInTheDocument()
    expect(
      within(sheet).getByRole('combobox', { name: /Document type for BO_Wien/i })
    ).toHaveTextContent('Other base document')
    expect(
      fetchSpy.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'PATCH')
    ).toBe(false)

    await user.click(within(sheet).getByRole('button', { name: 'Accept' }))

    await waitFor(() => {
      const patch = fetchSpy.mock.calls.find(
        ([url, init]) =>
          typeof url === 'string' &&
          url.includes('/BO_Wien_konsolidiert.pdf/doc-class') &&
          (init as RequestInit | undefined)?.method === 'PATCH'
      )
      expect(patch && JSON.parse((patch[1] as RequestInit).body as string)).toEqual({
        doc_class: 'law',
      })
    })
  })

  test('selecting rows reveals bulk actions and reclassifies every selected document', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(STATUS))
    vi.stubGlobal('fetch', fetchSpy)
    const user = userEvent.setup()

    render(<BaseKnowledge />)
    await screen.findByText('oib-richtlinie-2.pdf')

    await user.click(screen.getByRole('checkbox', { name: 'Select oib-richtlinie-2.pdf' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select oenorm-b-1600.pdf' }))

    const selectionBar = await screen.findByTestId('data-toolbar-selection')
    expect(selectionBar).toHaveTextContent('2 selected')

    await user.click(within(selectionBar).getByRole('combobox', { name: 'Change document type' }))
    await user.click(screen.getByRole('option', { name: 'Law / building code' }))

    await waitFor(() => {
      const patched = fetchSpy.mock.calls
        .filter(
          ([url, init]) =>
            typeof url === 'string' &&
            url.includes('/doc-class') &&
            (init as RequestInit | undefined)?.method === 'PATCH'
        )
        .map(([url]) => url as string)
      expect(patched).toHaveLength(2)
      expect(patched.some((url) => url.includes('oib-richtlinie-2.pdf'))).toBe(true)
      expect(patched.some((url) => url.includes('oenorm-b-1600.pdf'))).toBe(true)
    })
  })

  test('re-indexing sends exactly the selected documents in one request', async () => {
    const fetchSpy = vi.fn((url: string, _init?: RequestInit) => {
      if (url.includes('/reingest')) {
        return Promise.resolve(
          jsonResponse({
            status: 'pending',
            queued: ['oib-richtlinie-2.pdf'],
            unknown: [],
            message: 'ok',
          })
        )
      }
      return Promise.resolve(jsonResponse(STATUS))
    })
    vi.stubGlobal('fetch', fetchSpy as unknown as typeof fetch)
    const user = userEvent.setup()

    render(<BaseKnowledge />)
    await screen.findByText('oib-richtlinie-2.pdf')

    await user.click(screen.getByRole('checkbox', { name: 'Select oib-richtlinie-2.pdf' }))
    const selectionBar = await screen.findByTestId('data-toolbar-selection')
    await user.click(within(selectionBar).getByRole('button', { name: /Re-index/i }))

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Re-index 1 document?')
    expect(within(dialog).getByTestId('confirm-name-list')).toHaveTextContent(
      'oib-richtlinie-2.pdf'
    )
    expect(dialog).toHaveTextContent(/costs model calls/)
    expect(requestsTo(fetchSpy, '/reingest')).toHaveLength(0)
    await user.click(within(dialog).getByRole('button', { name: 'Re-index 1 document' }))

    await waitFor(() => {
      const calls = fetchSpy.mock.calls.filter(
        ([url]) => typeof url === 'string' && url.includes('/reingest')
      )
      expect(calls).toHaveLength(1)
      const [, init] = calls[0]
      expect((init as RequestInit).method).toBe('POST')
      expect(JSON.parse((init as RequestInit).body as string)).toEqual({
        fileNames: ['oib-richtlinie-2.pdf'],
      })
    })
  })

  test('a re-index longer than the page follows says so, and goes on when asked', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const slow = { ...STATUS, files: STATUS.files.map((one, index) => (index === 0 ? { ...one, state: 'pending' as const } : one)) }
    const fetchSpy = vi.fn((url: string, _init?: RequestInit) =>
      Promise.resolve(jsonResponse(url.includes('/reingest') ? { queued: ['oib-richtlinie-2.pdf'] } : slow))
    )
    vi.stubGlobal('fetch', fetchSpy as unknown as typeof fetch)
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render(<BaseKnowledge />)
    await user.click(await screen.findByRole('checkbox', { name: 'Select oib-richtlinie-2.pdf' }))
    await user.click(within(await screen.findByTestId('data-toolbar-selection')).getByRole('button', { name: /Re-index/i }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Re-index 1 document' }))
    await waitFor(() => expect(requestsTo(fetchSpy, '/reingest')).toHaveLength(1))

    await act(() => vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * (MAX_POLLS + 1)))
    expect(screen.getByTestId('reingest-slow')).toHaveTextContent('This list no longer updates on its own.')
    const asked = requestsTo(fetchSpy, '/documents').length
    await act(() => vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3))
    expect(requestsTo(fetchSpy, '/documents')).toHaveLength(asked)

    await user.click(screen.getByRole('button', { name: 'Keep checking' }))
    await act(() => vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS))
    expect(screen.queryByTestId('reingest-slow')).not.toBeInTheDocument()
    expect(requestsTo(fetchSpy, '/documents').length).toBeGreaterThan(asked)
  })

  test('re-indexing nothing the corpus still has reports it instead of claiming success', async () => {
    const fetchSpy = vi.fn((url: string, _init?: RequestInit) => {
      if (url.includes('/reingest')) {
        return Promise.resolve(
          jsonResponse({ status: 'noop', queued: [], unknown: ['gone.pdf'], message: '' })
        )
      }
      return Promise.resolve(jsonResponse(STATUS))
    })
    vi.stubGlobal('fetch', fetchSpy as unknown as typeof fetch)
    const user = userEvent.setup()

    render(<BaseKnowledge />)
    await screen.findByText('oib-richtlinie-2.pdf')

    await user.click(screen.getByRole('checkbox', { name: 'Select oib-richtlinie-2.pdf' }))
    const selectionBar = await screen.findByTestId('data-toolbar-selection')
    await user.click(within(selectionBar).getByRole('button', { name: /Re-index/i }))
    await user.click(await screen.findByTestId('knowledge-reingest-confirm'))
    await waitFor(() => expect(toast.error).toHaveBeenCalled())

    await waitFor(() => {
      expect(screen.getByTestId('data-toolbar-selection')).toHaveTextContent('1 selected')
    })
  })

  test('pages through a corpus larger than one page', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(MANY)))
    const user = userEvent.setup()

    render(<BaseKnowledge />)
    await screen.findByText('base-01.pdf')

    expect(screen.getByText('1–10 of 14')).toBeInTheDocument()
    expect(screen.queryByText('base-14.pdf')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Next/ }))

    expect(await screen.findByText('base-14.pdf')).toBeInTheDocument()
    expect(screen.getByText('11–14 of 14')).toBeInTheDocument()
    expect(screen.queryByText('base-02.pdf')).not.toBeInTheDocument()
  })

  test('a failed status load offers a retry that refetches', async () => {
    let loads = 0
    const fetchSpy = vi.fn((url: string) => {
      if (url.startsWith('/api/platform/knowledge/texts')) return Promise.resolve(jsonResponse({ texts: [], nextCursor: null }))
      loads += 1
      return Promise.resolve(loads === 1 ? jsonResponse({ error: 'nope' }, false, 500) : jsonResponse(STATUS))
    })
    vi.stubGlobal('fetch', fetchSpy as unknown as typeof fetch)
    const user = userEvent.setup()

    render(<BaseKnowledge />)

    expect(await screen.findByText('The knowledge base could not be loaded.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Try again/i }))

    expect(await screen.findByText('oib-richtlinie-2.pdf')).toBeInTheDocument()
  })

  test('the German document-type labels equal the backend vocabulary', () => {
    expect(dePlatform.knowledge.docClasses).toEqual(DOC_CLASS_LABELS)
  })

  test('a failed refresh keeps the loaded table and says so in a toast', async () => {
    let loads = 0
    const fetchSpy = vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') return Promise.resolve(jsonResponse({ ok: true }))
      if (url.startsWith('/api/platform/knowledge/texts')) return Promise.resolve(jsonResponse({ texts: [], nextCursor: null }))
      loads += 1
      return Promise.resolve(
        loads === 1 ? jsonResponse(STATUS) : jsonResponse({ error: 'flaky' }, false, 502)
      )
    })
    vi.stubGlobal('fetch', fetchSpy as unknown as typeof fetch)
    const user = userEvent.setup()

    render(<BaseKnowledge />)
    const sheet = await openDetail(user, 'oenorm-b-1600.pdf')
    await user.click(within(sheet).getByRole('combobox', { name: /Document type for oenorm/ }))
    await user.click(screen.getByRole('option', { name: 'Law / building code' }))

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'The list could not be refreshed. Showing the last loaded state.'
      )
    )
    expect(screen.queryByText('The knowledge base could not be loaded.')).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Open details for oib-richtlinie-2.pdf', hidden: true })
    ).toBeInTheDocument()
  })

  test('cancelling the sync or re-index confirm sends nothing', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(STATUS))
    vi.stubGlobal('fetch', fetchSpy)
    const user = userEvent.setup()

    render(<BaseKnowledge />)
    await screen.findByText('oib-richtlinie-2.pdf')

    await pickMenu(user, /Sync corpus/)
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' })
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await user.click(screen.getByRole('checkbox', { name: 'Select oenorm-b-1600.pdf' }))
    await user.click(
      within(screen.getByTestId('data-toolbar-selection')).getByRole('button', { name: /Re-index/ })
    )
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' })
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    expect(requestsTo(fetchSpy, '/sync')).toHaveLength(0)
    expect(requestsTo(fetchSpy, '/reingest')).toHaveLength(0)
  })

  test('documents with issues can be re-indexed together from the overflow menu', async () => {
    const withIssues: KnowledgeBaseStatus = {
      ...STATUS,
      summary: { ...STATUS.summary, totalFiles: 5, ingested: 3, failed: 1, stale: 1 },
      files: [
        ...STATUS.files,
        file({ fileName: 'broken.pdf', state: 'failed', chunkCount: 0 }),
        file({ fileName: 'old.pdf', state: 'stale' }),
      ],
    }
    const fetchSpy = vi.fn((url: string, _init?: RequestInit) => {
      if (url.includes('/reingest')) {
        return Promise.resolve(
          jsonResponse({ status: 'pending', queued: ['broken.pdf', 'old.pdf'], unknown: [] })
        )
      }
      return Promise.resolve(jsonResponse(withIssues))
    })
    vi.stubGlobal('fetch', fetchSpy as unknown as typeof fetch)
    const user = userEvent.setup()

    render(<BaseKnowledge />)
    expect(
      within(await screen.findByTestId('knowledge-summary-issues')).getByText('2')
    ).toBeInTheDocument()

    await pickMenu(user, /Re-index issues \(2\)/)
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Re-index 2 documents?')
    await user.click(within(dialog).getByRole('button', { name: 'Re-index 2 documents' }))

    await waitFor(() => {
      const [call] = requestsTo(fetchSpy, '/reingest', 'POST')
      expect(JSON.parse((call[1] as RequestInit).body as string)).toEqual({
        fileNames: ['broken.pdf', 'old.pdf'],
      })
    })
  })

  test('the status filter narrows the table to documents that need attention', async () => {
    const withIssue: KnowledgeBaseStatus = {
      ...STATUS,
      files: [...STATUS.files, file({ fileName: 'broken.pdf', state: 'failed', chunkCount: 0 })],
    }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(withIssue)))
    const user = userEvent.setup()

    render(<BaseKnowledge />)
    await screen.findByText('broken.pdf')
    await user.click(screen.getByRole('combobox', { name: 'Status' }))
    await user.click(screen.getByRole('option', { name: 'Has issues' }))

    await waitFor(() => expect(screen.queryByText('oib-richtlinie-2.pdf')).not.toBeInTheDocument())
    expect(screen.getByText('broken.pdf')).toBeInTheDocument()
  })

  test('read-only platform staff see the corpus without any write control', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(STATUS)))
    const user = userEvent.setup()

    render(
      <PlatformAccessProvider permissions={[PLATFORM_PERMISSIONS.settingsView]}>
        <BaseKnowledge />
      </PlatformAccessProvider>
    )
    await screen.findByText('oib-richtlinie-2.pdf')

    expect(screen.getByTestId('knowledge-read-only')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add documents/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'More actions' })).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()

    const sheet = await openDetail(user, 'oib-richtlinie-2.pdf')
    expect(within(sheet).getByRole('button', { name: 'View PDF' })).toBeInTheDocument()
    expect(within(sheet).queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument()
    expect(within(sheet).queryByRole('textbox')).not.toBeInTheDocument()
    expect(within(sheet).queryByRole('combobox')).not.toBeInTheDocument()
  })
})
