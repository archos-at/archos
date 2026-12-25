import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/search/saved-search-client', async (importActual) => ({
  SavedSearchError: (await importActual<typeof import('@/lib/search/saved-search-client')>()).SavedSearchError,
  listSavedSearches: vi.fn(),
  createSavedSearch: vi.fn(),
  updateSavedSearch: vi.fn(),
  deleteSavedSearch: vi.fn(),
}))

import { SavedSearchError, createSavedSearch, deleteSavedSearch, listSavedSearches, updateSavedSearch, type SavedSearchView } from '@/lib/search/saved-search-client'
import { useSavedSearches } from './use-saved-searches'

const MINE: SavedSearchView = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Einreichpläne, aktuell',
  scope: {},
  query: { text: 'Einreichplan' },
  shared: false,
  ownedByMe: true,
  ownerName: null,
  createdAt: '2026-10-21T09:10:00.000Z',
}
const PLANS: SavedSearchView = { ...MINE, display: { view: 'register', columns: ['title', 'folder'] } }
const OTHER: SavedSearchView = { ...MINE, id: '22222222-2222-4222-8222-222222222222', name: 'Brandschutz' }
const UNDO_MS = 1000

async function loaded(options: Parameters<typeof useSavedSearches>[0] = {}) {
  const hook = renderHook(() => useSavedSearches({ undoMs: UNDO_MS, ...options }))
  await waitFor(() => expect(hook.result.current.items).toHaveLength(2))
  return hook
}

describe('useSavedSearches: delete with undo', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listSavedSearches).mockResolvedValue([MINE, OTHER])
    vi.mocked(deleteSavedSearch).mockResolvedValue(undefined)
  })
  afterEach(() => vi.useRealTimers())

  it('takes the search out of the list at once and deletes it when the window closes', async () => {
    const { result } = await loaded()
    vi.useFakeTimers()
    act(() => result.current.remove(MINE))
    expect(result.current.items?.map((item) => item.id)).toEqual([OTHER.id])
    expect(deleteSavedSearch).not.toHaveBeenCalled()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(UNDO_MS)
    })
    expect(deleteSavedSearch).toHaveBeenCalledWith(MINE.id)
    expect(result.current.items?.map((item) => item.id)).toEqual([OTHER.id])
  })

  it('puts it back on undo, and the server never hears of the delete', async () => {
    const { result } = await loaded()
    vi.useFakeTimers()
    act(() => result.current.remove(MINE))
    act(() => result.current.undoRemove(MINE))
    expect(result.current.items?.map((item) => item.id)).toEqual([MINE.id, OTHER.id])

    await act(async () => {
      await vi.advanceTimersByTimeAsync(UNDO_MS * 2)
    })
    expect(deleteSavedSearch).not.toHaveBeenCalled()
  })

  it('brings it back and says so when the server refuses the delete', async () => {
    vi.mocked(deleteSavedSearch).mockRejectedValue(new Error('500'))
    const onRemoveFailed = vi.fn()
    const { result } = await loaded({ onRemoveFailed })
    vi.useFakeTimers()
    act(() => result.current.remove(MINE))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(UNDO_MS)
    })
    expect(onRemoveFailed).toHaveBeenCalledTimes(1)
    expect(result.current.items?.map((item) => item.id)).toEqual([MINE.id, OTHER.id])
  })

  it('sends a delete still waiting when the list goes away, so leaving never brings it back', async () => {
    const { result, unmount } = await loaded()
    act(() => result.current.remove(MINE))
    unmount()
    expect(deleteSavedSearch).toHaveBeenCalledWith(MINE.id)
  })

  it('saves it again on undo when the delete was sent because the tab was hidden', async () => {
    const again = { ...MINE, id: '33333333-3333-4333-8333-333333333333' }
    vi.mocked(createSavedSearch).mockResolvedValue(again)
    const { result } = await loaded()
    act(() => result.current.remove(PLANS))
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
    hidden.mockRestore()
    expect(deleteSavedSearch).toHaveBeenCalledWith(MINE.id)

    await act(async () => result.current.undoRemove(PLANS))
    expect(createSavedSearch).toHaveBeenCalledWith({ name: MINE.name, scope: MINE.scope, query: MINE.query, display: PLANS.display, shared: false })
    await waitFor(() => expect(result.current.items?.map((item) => item.id)).toEqual([again.id, OTHER.id]))
  })

  it('saves it again on undo when the page was left', async () => {
    vi.mocked(createSavedSearch).mockResolvedValue(MINE)
    const { result, unmount } = await loaded()
    act(() => result.current.remove(MINE))
    unmount()
    result.current.undoRemove(MINE)
    await waitFor(() => expect(createSavedSearch).toHaveBeenCalledTimes(1))
  })
})

describe('useSavedSearches: rename', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listSavedSearches).mockResolvedValue([MINE, OTHER])
  })

  it('says a name is taken on 409 and keeps the old one; any other refusal is a failure', async () => {
    vi.mocked(updateSavedSearch).mockRejectedValueOnce(new SavedSearchError(409)).mockRejectedValueOnce(new SavedSearchError(500))
    const { result } = await loaded()
    let outcomes: string[] = []
    await act(async () => {
      outcomes = [await result.current.rename(MINE, 'Brandschutz'), await result.current.rename(MINE, 'X')]
    })
    expect(outcomes).toEqual(['taken', 'failed'])
    expect(result.current.items?.[0]?.name).toBe(MINE.name)
  })
})

describe('useSavedSearches: save', () => {
  const { name, scope, query, shared } = MINE
  const DRAFT = { name, scope, query, shared }

  beforeEach(() => vi.clearAllMocks())

  it('loads the list again when it never came, instead of showing the new search as the only one', async () => {
    vi.mocked(listSavedSearches).mockRejectedValueOnce(new SavedSearchError(500)).mockResolvedValue([MINE, OTHER])
    vi.mocked(createSavedSearch).mockResolvedValue(MINE)
    const { result } = renderHook(() => useSavedSearches({ undoMs: UNDO_MS }))
    await waitFor(() => expect(result.current.failed).toBe(true))
    await act(async () => void (await result.current.save(DRAFT)))
    await waitFor(() => expect(result.current.items?.map((item) => item.id)).toEqual([MINE.id, OTHER.id]))
    expect(result.current.failed).toBe(false)
  })

  it('goes on saying the list did not load when it fails again', async () => {
    vi.mocked(listSavedSearches).mockRejectedValue(new SavedSearchError(500))
    vi.mocked(createSavedSearch).mockResolvedValue(MINE)
    const { result } = renderHook(() => useSavedSearches({ undoMs: UNDO_MS }))
    await waitFor(() => expect(result.current.failed).toBe(true))
    await act(async () => void (await result.current.save(DRAFT)))
    await waitFor(() => expect(listSavedSearches).toHaveBeenCalledTimes(2))
    expect(result.current.failed).toBe(true)
  })

  it('says a name is taken on 409; any other refusal is a failure', async () => {
    vi.mocked(listSavedSearches).mockResolvedValue([MINE, OTHER])
    vi.mocked(createSavedSearch).mockRejectedValueOnce(new SavedSearchError(409)).mockRejectedValueOnce(new SavedSearchError(500)).mockResolvedValueOnce(MINE)
    const { result } = await loaded()
    let outcomes: unknown[] = []
    await act(async () => {
      outcomes = [await result.current.save(DRAFT), await result.current.save(DRAFT), await result.current.save(DRAFT)]
    })
    expect(outcomes).toEqual(['taken', 'failed', 'saved'])
  })
})
