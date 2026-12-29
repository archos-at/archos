import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('./use-live-events', () => ({ useLiveEvents: () => ({ connected: false }) }))
vi.mock('../lib/event-hub', () => ({ announceHere: vi.fn() }))
vi.mock('@/lib/push/browser', () => ({ closeNotifications: vi.fn(async () => undefined), setAppBadge: vi.fn() }))

import type { InboxClient, ListInboxQuery } from '@/lib/inbox/client'
import type { InboxItemView, InboxListFilter, InboxListResponse } from '@/lib/inbox/types'
import { announceHere } from '../lib/event-hub'
import { useInboxList, type UseInboxListResult } from './use-inbox'

const view = (id: string): InboxItemView =>
  ({ id, type: 'conversation.activity', state: 'unread', archived: false, updatedAt: '2026-12-20T08:00:00.000Z' }) as Partial<InboxItemView> as InboxItemView

const page = (ids: string[], nextCursor: string | null): InboxListResponse => ({
  items: ids.map(view),
  pending: 1,
  counts: { requests: 1, news: 0, unread: 2, later: 0 },
  hasMore: nextCursor !== null,
  nextCursor,
})

function client(pages: Record<string, InboxListResponse>): InboxClient {
  const ok = async () => ({ affected: 1, pending: 0 })
  return {
    list: vi.fn(async ({ cursor }: ListInboxQuery = {}) => pages[cursor ?? 'first']),
    summary: vi.fn(async () => ({ pending: 0, unread: 0 })),
    markRead: vi.fn(ok),
    markAllRead: vi.fn(ok),
    markNewsRead: vi.fn(ok),
    markMarkRead: vi.fn(ok),
    markMarksSetRead: vi.fn(ok),
    markRevisionRead: vi.fn(ok),
    unreadMarks: vi.fn(async () => []),
    markUnread: vi.fn(ok),
    archive: vi.fn(ok),
    unarchive: vi.fn(ok),
    snooze: vi.fn(ok),
    unsnooze: vi.fn(ok),
    archiveAll: vi.fn(async () => ({ affected: 2, pending: 0, archivedAt: '2026-11-24T10:00:00.000Z' })),
    archiveMany: vi.fn(async () => ({ affected: 2, pending: 0, archivedAt: '2026-11-24T10:00:00.000Z' })),
    waitingOn: vi.fn(async () => ({ waiting: [] })),
    remind: vi.fn(async () => ({ reminded: 1 })),
    unarchiveAll: vi.fn(ok),
  }
}

describe('useInboxList', () => {
  it('puts away exactly the items it was given, never what came in meanwhile', async () => {
    const inbox = client({ first: page(['a', 'b', 'c'], null) })
    const { result } = renderHook(() => useInboxList(true, 'news', inbox))
    await waitFor(() => expect(result.current.items).toHaveLength(3))
    vi.mocked(inbox.list).mockResolvedValue(page(['c'], null))
    await act(() => result.current.archiveMany(['a', 'b']))
    expect(inbox.archiveMany).toHaveBeenCalledExactlyOnceWith(['a', 'b'])
    expect(result.current.items.map((item) => item.id)).toEqual(['c'])
  })

  it('tells the bell on this page when the live stream does not', async () => {
    const inbox = client({ first: page(['a'], null) })
    const { result } = renderHook(() => useInboxList(true, 'news', inbox))
    await waitFor(() => expect(result.current.items).toHaveLength(1))
    await act(() => result.current.markRead(['a']))
    expect(announceHere).toHaveBeenCalledWith({ kind: 'inbox.changed', pending: -1 })
  })

  it('loads older pages below the first, and keeps them when the first is read again', async () => {
    const inbox = client({ first: page(['a', 'b'], 'c1'), c1: page(['c', 'd'], 'c2'), c2: page(['e'], null) })
    const { result } = renderHook(() => useInboxList(true, 'all', inbox))
    await waitFor(() => expect(result.current.hasMore).toBe(true))

    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.items.map((item) => item.id)).toEqual(['a', 'b', 'c', 'd']))
    expect(inbox.list).toHaveBeenLastCalledWith({ filter: 'all', cursor: 'c1' })
    expect(result.current.hasMore).toBe(true)

    await act(() => result.current.markRead(['a']))
    expect(result.current.items.map((item) => item.id)).toEqual(['a', 'b', 'c', 'd'])

    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.items.map((item) => item.id)).toEqual(['a', 'b', 'c', 'd', 'e']))
    expect(result.current.hasMore).toBe(false)
  })

  it('re-reads every page the reader loaded, so a row pushed off the first page is not lost in the gap', async () => {
    const pages: Record<string, InboxListResponse> = { first: page(['a', 'b'], 'c1'), c1: page(['c', 'd'], null) }
    const inbox = client(pages)
    const { result } = renderHook(() => useInboxList(true, 'all', inbox))
    await waitFor(() => expect(result.current.hasMore).toBe(true))
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.items.map((item) => item.id)).toEqual(['a', 'b', 'c', 'd']))

    pages.first = page(['new', 'a'], 'c2')
    pages.c2 = page(['b', 'c'], 'c3')
    pages.c3 = page(['d'], null)
    act(() => void result.current.refresh())

    await waitFor(() => expect(result.current.items.map((item) => item.id)).toEqual(['new', 'a', 'b', 'c']))
    expect(result.current.hasMore).toBe(true)
  })

  it('never shows one filter’s rows under another: a switch is loading from its first render', async () => {
    const inbox = client({ first: page(['a'], null) })
    const { result, rerender } = renderHook(({ filter }) => useInboxList(true, filter, inbox), {
      initialProps: { filter: 'all' as InboxListFilter },
    })
    await waitFor(() => expect(result.current.items.map((item) => item.id)).toEqual(['a']))
    rerender({ filter: 'archived' })
    expect(result.current.items).toEqual([])
    expect(result.current.loading).toBe(true)
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.items.map((item) => item.id)).toEqual(['a'])
  })

  it('drops an older page that arrives after the filter changed', async () => {
    let release: (value: InboxListResponse) => void = () => undefined
    const inbox = client({ first: page(['a'], 'c1') })
    vi.mocked(inbox.list).mockImplementation(async ({ cursor }: ListInboxQuery = {}) =>
      cursor ? new Promise<InboxListResponse>((resolve) => (release = resolve)) : page(['a'], 'c1')
    )
    const { result, rerender } = renderHook(({ filter }) => useInboxList(true, filter, inbox), {
      initialProps: { filter: 'all' as InboxListFilter },
    })
    await waitFor(() => expect(result.current.hasMore).toBe(true))
    act(() => result.current.loadMore())
    rerender({ filter: 'unread' })
    await waitFor(() => expect(result.current.loading).toBe(false))
    await act(async () => release(page(['stale'], 'stale-cursor')))
    expect(result.current.items.map((item) => item.id)).toEqual(['a'])
    expect(inbox.list).not.toHaveBeenCalledWith({ filter: 'unread', cursor: 'stale-cursor' })
  })

  it('takes a change back when the server refuses it', async () => {
    const inbox = client({ first: page(['a'], null) })
    vi.mocked(inbox.markRead).mockRejectedValueOnce(new Error('refused'))
    const { result } = renderHook(() => useInboxList(true, 'all', inbox))
    await waitFor(() => expect(result.current.loading).toBe(false))
    await act(() => result.current.markRead(['a']))
    expect(result.current.items[0]?.state).toBe('unread')
  })

  it.each([
    ['unsnooze', async (list: UseInboxListResult) => void (await list.unsnooze('a'))],
    ['unarchiveAll', async (list: UseInboxListResult) => void (await list.unarchiveAll('2026-11-24T10:00:00.000Z'))],
    ['refresh', async (list: UseInboxListResult) => list.refresh()],
  ])('an undo pressed on the next shelf reads that shelf again (%s)', async (_, undo) => {
    const inbox = client({ first: page(['a'], null) })
    vi.mocked(inbox.list).mockImplementation(async ({ filter }: ListInboxQuery = {}) => page([`of ${filter}`], null))
    const { result, rerender } = renderHook(({ filter }) => useInboxList(true, filter, inbox), { initialProps: { filter: 'requests' as InboxListFilter } })
    await waitFor(() => expect(result.current.loading).toBe(false))
    const undoOfTheFirstShelf = result.current
    rerender({ filter: 'later' })
    await waitFor(() => expect(result.current.items.map((item) => item.id)).toEqual(['of later']))

    await act(() => undo(undoOfTheFirstShelf))
    expect(result.current.loading).toBe(false)
    expect(result.current.items.map((item) => item.id)).toEqual(['of later'])
  })

  it('a change refused after the shelf was left does not put its rows on the next one', async () => {
    let refuse = (): void => undefined
    const inbox = client({ first: page(['a'], null) })
    vi.mocked(inbox.list).mockImplementation(async ({ filter }: ListInboxQuery = {}) => page([`of ${filter}`], null))
    vi.mocked(inbox.archive).mockImplementation(() => new Promise((_, reject) => (refuse = () => reject(new Error('refused')))))
    const { result, rerender } = renderHook(({ filter }) => useInboxList(true, filter, inbox), { initialProps: { filter: 'requests' as InboxListFilter } })
    await waitFor(() => expect(result.current.loading).toBe(false))
    let written: Promise<boolean> | undefined
    act(() => void (written = result.current.archive('of requests')))
    rerender({ filter: 'later' })
    await waitFor(() => expect(result.current.items.map((item) => item.id)).toEqual(['of later']))

    refuse()
    await act(async () => expect(await written).toBe(false))
    expect(result.current.items.map((item) => item.id)).toEqual(['of later'])
  })

  it('empties the list at once and hands back what undoes it', async () => {
    const inbox = client({ first: page(['a', 'b'], null) })
    const { result } = renderHook(() => useInboxList(true, 'news', inbox))
    await waitFor(() => expect(result.current.loading).toBe(false))
    vi.mocked(inbox.list).mockResolvedValue(page([], null))
    let archivedAt: string | null = null
    await act(async () => {
      archivedAt = await result.current.archiveMany(['a', 'b'])
    })
    expect(archivedAt).toBe('2026-11-24T10:00:00.000Z')
    expect(result.current.items).toEqual([])
    await act(() => result.current.unarchiveAll('2026-11-24T10:00:00.000Z'))
    expect(inbox.unarchiveAll).toHaveBeenCalledWith('2026-11-24T10:00:00.000Z')
  })

  it('puts the list back when emptying it is refused', async () => {
    const inbox = client({ first: page(['a'], null) })
    vi.mocked(inbox.archiveMany).mockRejectedValueOnce(new Error('refused'))
    const { result } = renderHook(() => useInboxList(true, 'news', inbox))
    await waitFor(() => expect(result.current.loading).toBe(false))
    let archivedAt: string | null = 'unset'
    await act(async () => {
      archivedAt = await result.current.archiveMany(['a'])
    })
    expect(archivedAt).toBeNull()
    expect(result.current.items.map((item) => item.id)).toEqual(['a'])
  })

  it('takes a postponed item off the list at once, and puts it back when that is refused', async () => {
    const inbox = client({ first: page(['a', 'b'], null) })
    vi.mocked(inbox.snooze).mockRejectedValueOnce(new Error('refused'))
    const { result } = renderHook(() => useInboxList(true, 'requests', inbox))
    await waitFor(() => expect(result.current.items).toHaveLength(2))
    let done: boolean | undefined
    await act(async () => {
      done = await result.current.snooze('a', '2026-12-23T07:00:00.000Z')
    })
    expect(inbox.snooze).toHaveBeenCalledExactlyOnceWith('a', '2026-12-23T07:00:00.000Z')
    expect(done).toBe(false)
    expect(result.current.items.map((item) => item.id)).toEqual(['a', 'b'])
  })
})
