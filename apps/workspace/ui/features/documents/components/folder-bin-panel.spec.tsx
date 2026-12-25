import { render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { toast } from 'sonner'
import type { FolderBinEntry, FolderBinListing } from '@/adapters/api/folder-bin-client'
import { FolderBinPanel } from './folder-bin-panel'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), loading: vi.fn(() => 'run-toast'), dismiss: vi.fn() } }))

const entry = (overrides: Partial<FolderBinEntry> = {}): FolderBinEntry => ({
  folderId: 'f-vertraege',
  name: 'Verträge',
  path: 'Verwaltung/Verträge',
  deletedAt: '2026-10-04T09:12:00Z',
  deletedBy: { userId: 'user_gf', name: 'Gerda Fischer' },
  purgeAfter: '2026-10-18T09:12:00Z',
  status: 'pending',
  documents: 14,
  folders: 2,
  canRestore: true,
  document: null,
  subpages: 0,
  ...overrides,
})

const listing = (entries: FolderBinEntry[], rights: Partial<FolderBinListing> = {}): FolderBinListing => ({
  entries,
  canPurge: false,
  purgeable: 0,
  nextCursor: null,
  ...rights,
})

const answer = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body })

describe('FolderBinPanel (the Papierkorb)', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
    vi.mocked(toast.success).mockClear()
    vi.mocked(toast.error).mockClear()
  })

  test('lists who deleted what, when, what it holds and when it goes for good', () => {
    render(<FolderBinPanel shelf={{ kind: 'project', projectId: 'p1' }} initial={listing([entry()])} />)
    expect(screen.getByText('Verträge')).toBeDefined()
    const desk = screen.getByTestId('bin-meta-f-vertraege')
    expect(desk).toHaveTextContent(/14 documents · 2 folders · deleted by Gerda Fischer on .* · kept until/)
    const phone = screen.getAllByTestId('bin-meta-phone-f-vertraege').map((line) => line.textContent?.replace(/\s+/g, ' '))
    expect(phone).toEqual(['14 documents · 2 folders', expect.stringMatching(/^kept until .* · Gerda Fischer$/)])
  })

  test('a deleted page says how many pages went with it', () => {
    const page = { document: { id: 'd-1', name: 'Handbuch.md', isPage: true }, name: 'Handbuch', documents: 4, folders: 0 }
    render(
      <FolderBinPanel
        shelf={{ kind: 'project', projectId: 'p1' }}
        initial={listing([entry({ ...page, folderId: 'f-with', subpages: 3 }), entry({ ...page, folderId: 'f-one', subpages: 1 }), entry({ ...page, folderId: 'f-alone', documents: 1 })])}
      />
    )
    expect(screen.getByTestId('bin-meta-f-with')).toHaveTextContent(/^with 3 subpages · deleted by Gerda Fischer/)
    expect(screen.getByTestId('bin-meta-f-one')).toHaveTextContent(/^with one subpage · deleted by/)
    expect(screen.getByTestId('bin-meta-f-alone')).toHaveTextContent(/^deleted by Gerda Fischer/)
    expect(screen.getAllByTestId('bin-meta-phone-f-with')[0]).toHaveTextContent('with 3 subpages')
  })

  test('in the Ablage’s window it reads the bin itself, and a blocked row gives its short reason', async () => {
    const fetch = vi.fn(async (_url: string) =>
      answer(200, listing([entry(), entry({ folderId: 'f-ro', name: 'Honorare', canRestore: false, restoreBlocked: 'folder_read_only' })])),
    )
    vi.stubGlobal('fetch', fetch)
    render(<FolderBinPanel shelf={{ kind: 'project', projectId: 'p1' }} inDialog />)
    expect(screen.getByTestId('folder-bin-loading')).toBeDefined()
    expect(await screen.findByText('Verträge')).toBeDefined()
    expect(String(fetch.mock.calls[0]?.[0])).toContain('/api/projects/p1/bin')
    expect(screen.getByTestId('bin-blocked-f-ro')).toHaveTextContent('read only')
  })

  test('offers restore only where the reader may restore, and purge only to a project admin', () => {
    render(
      <FolderBinPanel shelf={{ kind: 'project', projectId: 'p1' }} initial={listing([entry(), entry({ folderId: 'f-ro', name: 'Honorare', canRestore: false, restoreBlocked: 'folder_read_only' })])} />
    )
    expect(screen.getByTestId('bin-restore-f-vertraege')).toBeDefined()
    expect(screen.queryByTestId('bin-restore-f-ro')).toBeNull()
    expect(screen.getByTestId('bin-blocked-f-ro')).toHaveTextContent('you may only read this folder')
    expect(screen.queryByTestId('bin-purge-f-vertraege')).toBeNull()
  })

  test('restoring a folder whose parent is gone says it came back at the top of the project', async () => {
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(answer(200, { restoredTo: 'root', folders: 1, documents: 3 }))
      .mockResolvedValueOnce(answer(200, listing([])))
    vi.stubGlobal('fetch', fetchSpy)
    render(<FolderBinPanel shelf={{ kind: 'project', projectId: 'p1' }} initial={listing([entry()])} />)

    await userEvent.click(screen.getByTestId('bin-restore-f-vertraege'))

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        '“Verträge” is restored at the top of the project, because its parent folder is deleted.'
      )
    )
    expect(fetchSpy.mock.calls[0][0]).toBe('/api/projects/p1/bin/f-vertraege/restore')
    expect(await screen.findByText('The bin is empty.')).toBeDefined()
  })

  test('a document binned on its own is restored as the document, back to its folder', async () => {
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(answer(200, { documentId: 'd1', folderId: 'f-plaene', restoredTo: 'original' }))
      .mockResolvedValueOnce(answer(200, listing([])))
    vi.stubGlobal('fetch', fetchSpy)
    const binned = entry({ folderId: 'f-holder', name: 'Plan.pdf', document: { id: 'd1', name: 'Plan.pdf', isPage: false } })
    render(<FolderBinPanel shelf={{ kind: 'project', projectId: 'p1' }} initial={listing([binned])} />)

    expect(screen.getByText('Plan.pdf')).toBeDefined()
    await userEvent.click(screen.getByTestId('bin-restore-f-holder'))

    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    expect(fetchSpy.mock.calls[0][0]).toBe('/api/documents/d1/restore')
  })

  test('a page stands in the bin as a page, a file by its format', () => {
    const page = entry({ folderId: 'f-page', name: 'Bemusterung', path: 'Bemusterung', document: { id: 'd2', name: 'Bemusterung.md', isPage: true } })
    const plan = entry({ folderId: 'f-holder', name: 'Plan.pdf', document: { id: 'd1', name: 'Plan.pdf', isPage: false } })
    render(<FolderBinPanel shelf={{ kind: 'project', projectId: 'p1' }} initial={listing([page, plan])} />)
    expect(screen.getByTestId('bin-page-f-page')).toBeInTheDocument()
    expect(screen.queryByTestId('bin-page-f-holder')).toBeNull()
    expect(screen.getByText('PDF')).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(/\.md|\bMD\b/)
  })

  test('a further page is read when the server says there is one', async () => {
    const fetchSpy = vi.fn().mockResolvedValueOnce(answer(200, listing([entry({ folderId: 'f-older', name: 'Older' })])))
    vi.stubGlobal('fetch', fetchSpy)
    render(<FolderBinPanel shelf={{ kind: 'project', projectId: 'p1' }} initial={listing([entry()], { nextCursor: 'next-page' })} />)

    await userEvent.click(screen.getByText('Load more'))

    expect(await screen.findByText('Older')).toBeDefined()
    expect(screen.getByText('Verträge')).toBeDefined()
    expect(String(fetchSpy.mock.calls[0][0])).toContain('cursor=next-page')
  })

  test('a folder restored while the next page loads does not come back with it', async () => {
    let answerNextPage: (value: unknown) => void = () => undefined
    const older = entry({ folderId: 'f-older', name: 'Older' })
    const movedUp = entry({ folderId: 'f-next', name: 'Pläne' })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('cursor=')) return new Promise((resolve) => (answerNextPage = resolve))
        if (url.endsWith('/restore')) return answer(200, { restoredTo: 'original', folders: 1, documents: 3 })
        return answer(200, listing([movedUp], { nextCursor: 'after-restore' }))
      })
    )
    render(<FolderBinPanel shelf={{ kind: 'project', projectId: 'p1' }} initial={listing([entry()], { nextCursor: 'next-page' })} />)

    await userEvent.click(screen.getByText('Load more'))
    await userEvent.click(screen.getByTestId('bin-restore-f-vertraege'))
    expect(await screen.findByText('Pläne')).toBeDefined()
    answerNextPage(answer(200, listing([movedUp, older])))

    expect(await screen.findByText('Older')).toBeDefined()
    expect(screen.queryByText('Verträge')).toBeNull()
    expect(screen.getAllByText('Pläne')).toHaveLength(1)
  })

  test('a name clash on restore asks for a rename', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(answer(409, { error: 'taken', details: { reason: 'folder-name-taken' } }))
    )
    render(<FolderBinPanel shelf={{ kind: 'project', projectId: 'p1' }} initial={listing([entry()])} />)
    await userEvent.click(screen.getByTestId('bin-restore-f-vertraege'))
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('A folder named “Verträge” already exists there. Rename it, then restore again.')
    )
  })

  test.each([
    ['restore-folder-first', 'Restore the folder “Verwaltung” first. It decides who may see “Verträge”.'],
    ['folder-list-deleted', 'The folder “Verwaltung” is deleted for good. It decided who may see “Verträge”. Only someone who sees every folder of the project can restore it now.'],
  ])('names the folder that decides who may see it (%s)', async (reason, said) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer(409, { error: 'refused', details: { reason, folderId: 'f-1', folderName: 'Verwaltung' } })))
    render(<FolderBinPanel shelf={{ kind: 'project', projectId: 'p1' }} initial={listing([entry()])} />)
    await userEvent.click(screen.getByTestId('bin-restore-f-vertraege'))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(said))
  })

  test('picks several entries and restores them together in one server run, never one request per entry', async () => {
    const run = { id: '6f1c2b8e-3d4a-4e5f-9a7b-1c2d3e4f5a6b', kind: 'restore', total: 2, done: 2, refused: [] }
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(answer(202, { ...run, status: 'done', completed: ['f-vertraege', 'f-plaene'] }))
      .mockResolvedValueOnce(answer(200, listing([])))
    vi.stubGlobal('fetch', fetchSpy)
    const entries = [entry(), entry({ folderId: 'f-plaene', name: 'Pläne' }), entry({ folderId: 'f-ro', name: 'Honorare', canRestore: false, restoreBlocked: 'folder_read_only' })]
    render(<FolderBinPanel shelf={{ kind: 'project', projectId: 'p1' }} initial={listing(entries)} />)

    expect(screen.queryByTestId('bin-select-f-ro')).toBeNull()
    await userEvent.click(screen.getByTestId('bin-select-f-vertraege'))
    await userEvent.click(screen.getByTestId('bin-select-f-plaene'))
    expect(screen.getByTestId('bin-toolbar')).toHaveTextContent('2 selected')
    await userEvent.click(screen.getByTestId('bin-restore-selected'))

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('2 entries restored.', { id: 'run-toast' }))
    expect(fetchSpy.mock.calls[0][0]).toBe('/api/documents/bin-entry-runs')
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body))).toEqual({
      scope: 'project',
      projectId: 'p1',
      kind: 'restore',
      folderIds: ['f-vertraege', 'f-plaene'],
    })
    expect(fetchSpy).toHaveBeenCalledTimes(2)
  })

  test('„Papierkorb leeren“ asks first, saying how many entries go for good, then empties in one server run', async () => {
    const run = { id: '6f1c2b8e-3d4a-4e5f-9a7b-1c2d3e4f5a6b', kind: 'purge', total: 3, done: 3 }
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(answer(202, { ...run, status: 'done', completed: ['a', 'b'], refused: [{ folderId: 'c', reason: 'legal_hold' }] }))
      .mockResolvedValueOnce(answer(200, listing([])))
    vi.stubGlobal('fetch', fetchSpy)
    render(<FolderBinPanel shelf={{ kind: 'personal', userId: 'u1' }} initial={listing([entry()], { canPurge: true, purgeable: 3 })} />)

    await userEvent.click(screen.getByTestId('bin-empty'))
    expect(await screen.findByText(/3 entries are deleted for good/)).toBeDefined()
    expect(fetchSpy).not.toHaveBeenCalled()
    await userEvent.click(screen.getByTestId('bin-empty-confirm'))

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('2 entries deleted for good.', { id: 'run-toast' }))
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('1 entry stays in the bin'))
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body))).toEqual({ scope: 'personal', kind: 'purge' })
  })

  test('offers no emptying to someone who may not purge, nor of a bin with nothing to purge', () => {
    const { unmount } = render(<FolderBinPanel shelf={{ kind: 'project', projectId: 'p1' }} initial={listing([entry()], { purgeable: 4 })} />)
    expect(screen.queryByTestId('bin-empty')).toBeNull()
    unmount()
    render(<FolderBinPanel shelf={{ kind: 'project', projectId: 'p1' }} initial={listing([entry()], { canPurge: true, purgeable: 0 })} />)
    expect(screen.queryByTestId('bin-empty')).toBeNull()
  })

  test('the bin of Meine Ablage reads from the caller’s own shelf and says where a restored folder went', async () => {
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(answer(200, { restoredTo: 'root', folders: 1, documents: 0 }))
      .mockResolvedValueOnce(answer(200, listing([])))
    vi.stubGlobal('fetch', fetchSpy)
    render(<FolderBinPanel shelf={{ kind: 'personal', userId: 'u1' }} initial={listing([entry()])} />)
    await userEvent.click(screen.getByTestId('bin-restore-f-vertraege'))
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('“Verträge” is restored at the top of My files, because its parent folder is deleted.')
    )
    expect(fetchSpy.mock.calls[0][0]).toBe('/api/personal-shelf/bin/f-vertraege/restore')
  })

  test('a legal hold on „Endgültig löschen" is said without naming the hold, and the entry stays', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(answer(409, { error: 'held', details: { reason: 'legal_hold' } }))
    )
    render(<FolderBinPanel shelf={{ kind: 'project', projectId: 'p1' }} initial={listing([entry()], { canPurge: true })} />)
    await userEvent.click(screen.getByTestId('bin-actions-f-vertraege'))
    await userEvent.click(await screen.findByTestId('bin-purge-f-vertraege'))
    await userEvent.click(await screen.findByTestId('bin-purge-confirm'))
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('This folder is under a retention obligation and cannot be deleted right now.')
    )
    expect(screen.getByText('Verträge')).toBeDefined()
  })

  describe('a document binned on its own', () => {
    const plan = entry({ folderId: 'f-holder', name: 'Plan.pdf', documents: 1, folders: 0, document: { id: 'd1', name: 'Plan.pdf', isPage: false } })
    const openPurge = async () => {
      await userEvent.click(screen.getByTestId('bin-actions-f-holder'))
      await userEvent.click(await screen.findByTestId('bin-purge-f-holder'))
      return screen.findByRole('dialog')
    }

    test('is called a document before it goes for good, and when that is refused', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer(409, { error: 'held', details: { reason: 'legal_hold' } })))
      render(<FolderBinPanel shelf={{ kind: 'project', projectId: 'p1' }} initial={listing([plan], { canPurge: true })} />)
      const dialog = await openPurge()
      expect(dialog).toHaveTextContent('The document is deleted now, with every revision and preview.')
      expect(dialog).toHaveTextContent('follows your organization’s setting.')
      expect(dialog).not.toHaveTextContent(/folder/)
      await userEvent.click(screen.getByTestId('bin-purge-confirm'))
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith('This document is under a retention obligation and cannot be deleted right now.')
      )
    })

    test('says how many subpages go with a page', async () => {
      const page = { ...plan, name: 'Handbuch', documents: 4, subpages: 3, document: { id: 'd1', name: 'Handbuch.md', isPage: true } }
      render(<FolderBinPanel shelf={{ kind: 'personal', userId: 'u1' }} initial={listing([page], { canPurge: true })} />)
      const dialog = await openPurge()
      expect(dialog).toHaveTextContent('The page and its 3 subpages are deleted now')
      expect(dialog).not.toHaveTextContent('organization')
    })

    test('is called a document when it cannot be restored', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer(500, { error: 'broken' })))
      render(<FolderBinPanel shelf={{ kind: 'project', projectId: 'p1' }} initial={listing([plan])} />)
      await userEvent.click(screen.getByTestId('bin-restore-f-holder'))
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('The document could not be restored. Please try again.'))
    })
  })
})
