import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { ROW_REVEAL } from '@/components/ui/row-hairline'
import type { FolderBinEntry, FolderBinListing } from '@/adapters/api/folder-bin-client'
import { FolderBinPanel } from './folder-bin-panel'

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    loading: vi.fn(() => 'reading'),
    dismiss: vi.fn(),
  },
}))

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

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the Papierkorb', () => {
  it('keeps the permanent action two deliberate steps from restore: a menu, then a confirm', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === 'DELETE'
        ? answer(200, { status: 'purged', counts: { documents: 14, folders: 2, memoryNotes: 0, answers: 0, conversations: 0, reports: 0, tracesErased: 0 } })
        : answer(200, listing([entry()], { canPurge: true }))
    )
    vi.stubGlobal('fetch', fetchMock)
    render(createElement(FolderBinPanel, { shelf: { kind: 'project', projectId: 'p1' } }))

    expect(await screen.findByTestId('bin-restore-f-vertraege')).toBeDefined()
    expect(screen.queryByTestId('bin-purge-f-vertraege')).toBeNull()

    const actions = screen.getByTestId('bin-actions-f-vertraege')
    for (const token of ROW_REVEAL.split(/\s+/).filter(Boolean)) expect(actions.classList).toContain(token)

    await userEvent.click(actions)
    const purge = await screen.findByTestId('bin-purge-f-vertraege')
    expect(purge.className).toMatch(/destructive/)
    await userEvent.click(purge)
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false)

    await userEvent.click(await screen.findByTestId('bin-purge-confirm'))
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([url, init]) => init?.method === 'DELETE' && String(url).endsWith('/bin/f-vertraege'))).toBe(true)
    )
    expect(toast.error).not.toHaveBeenCalled()
  })
})
