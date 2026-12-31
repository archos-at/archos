import { fireEvent, render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RootSortRunView, RootSortSummary } from '@/lib/filing/root-sort-types'
import { RootSortDialog } from './root-sort-dialog'

const READY: RootSortRunView = {
  id: 'run_1',
  status: 'ready',
  progress: { done: 2, total: 2 },
  waiting: false,
  recent: [],
  unreadable: 0,
  truncated: false,
  review: {
    folders: [{ id: 'plans', parentId: null, name: 'Pläne', path: 'Pläne' }],
    documents: [
      { id: 'doc_1', name: 'Grundriss.pdf' },
      { id: 'doc_2', name: 'Schnitt.pdf' },
    ],
    placements: ['doc_1', 'doc_2'].map((documentId) => ({
      documentId,
      folderId: 'plans',
      newFolderPath: null,
      reason: 'Ein Plan',
      confidence: 0.9,
    })),
    newFolders: [],
    failedDocumentIds: [],
  },
  moved: 0,
  moveFailures: [],
  undoFailures: [],
  error: null,
  groupingError: null,
  createdAt: '2026-07-01T10:00:00.000Z',
  updatedAt: '2026-07-01T10:00:00.000Z',
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('RootSortDialog', () => {
  it('starts every place a file can move to in one column', async () => {
    const summary: RootSortSummary = { files: 2, folders: 1, unreadable: 0, truncated: false, run: READY }
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(summary)))
    render(<RootSortDialog shelf={{ kind: 'office_shelf' }} open onOpenChange={() => {}} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Expand “Pläne”' }))

    await userEvent.click(screen.getByRole('button', { name: 'Choose a folder for “Grundriss.pdf”' }))

    const places = await screen.findAllByRole('menuitem')
    expect(places.length).toBeGreaterThan(1)
    expect(places.filter((place) => !place.querySelector('svg'))).toEqual([])
  })

  it('names the files that could not be moved when it was opened on a proposal that was ready', async () => {
    const summary: RootSortSummary = { files: 2, folders: 1, unreadable: 0, truncated: false, run: READY }
    const applied: RootSortRunView = {
      ...READY,
      status: 'applied',
      review: null,
      moved: 1,
      moveFailures: [{ documentId: 'doc_2', error: 'locked' }],
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) =>
        Response.json(init?.method === 'POST' ? applied : summary)
      )
    )
    render(<RootSortDialog shelf={{ kind: 'office_shelf' }} open onOpenChange={() => {}} />)

    fireEvent.click(await screen.findByRole('button', { name: 'Move 2 files' }))

    expect(await screen.findByText('1 file could not be moved')).toBeVisible()
    expect(screen.getByRole('listitem')).toHaveTextContent('Schnitt.pdf')
    expect(screen.queryByText('and 1 more')).toBeNull()
  })
})
