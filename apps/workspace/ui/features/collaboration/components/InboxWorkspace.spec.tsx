import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { act, render, screen, waitFor, within } from '@/test-utils'
import { AnnotationRequestError, getAnnotation } from '@/lib/annotations/client'
import type { AnnotationView } from '@/lib/annotations/types'
import type { InboxItemView, InboxListFilter } from '@/lib/inbox/types'

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }))
vi.mock('../hooks/use-inbox', () => ({ useInboxList: vi.fn(), useInboxBadge: vi.fn() }))
vi.mock('@/lib/annotations/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/annotations/client')>()),
  getAnnotation: vi.fn(),
}))
vi.mock('@/features/knowledge/components/page-region-thumbnail', () => ({ PageRegionThumbnail: () => null }))

const page = vi.hoisted(() => ({ search: '' }))
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/app/inbox',
  useSearchParams: () => new URLSearchParams(page.search),
}))

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

import { useInboxList, type UseInboxListResult } from '../hooks/use-inbox'
import type { InboxMarkClient } from '../hooks/use-mark-answer'
import { InboxWorkspace } from './InboxWorkspace'

const row = (id: string, overrides: Partial<InboxItemView> = {}): InboxItemView => ({
  id,
  type: 'annotation.assigned_to_you',
  state: 'unread',
  archived: false,
  read: false,
  actionable: true,
  resourceType: 'document',
  resourceId: 'doc-eg',
  anchorId: `mark-${id}`,
  actorName: 'Anna Weber',
  actorUserId: 'u-anna',
  count: 1,
  href: `/app/projects/p1/files?doc=doc-eg&review=1&mark=mark-${id}`,
  subject: 'Ground floor plan',
  projectName: 'Linzer Strasse housing',
  related: '4',
  excerpt: `Note ${id}`,
  mentions: [],
  variant: null,
  answerIn: 'row',
  createdAt: '2026-10-29T08:00:00Z',
  updatedAt: '2026-10-29T08:00:00Z',
  ...overrides,
})

function hook(items: InboxItemView[], overrides: Partial<UseInboxListResult> = {}): UseInboxListResult {
  return {
    items,
    pending: items.length,
    counts: { requests: 0, news: 0, unread: 0, later: 0 },
    loading: false,
    error: false,
    mutationError: false,
    dismissMutationError: vi.fn(),
    mutating: false,
    connected: true,
    refresh: vi.fn(),
    hasMore: false,
    loadingMore: false,
    loadMoreFailed: false,
    loadMore: vi.fn(),
    markRead: vi.fn(async () => {}),
    markUnread: vi.fn(async () => {}),
    archiveNews: vi.fn(async () => '2026-11-24T10:00:00.000Z'),
    snooze: vi.fn(async () => true),
    unsnooze: vi.fn(async () => true),
    unarchiveAll: vi.fn(async () => true),
    archive: vi.fn(async () => {}),
    unarchive: vi.fn(async () => true),
    ...overrides,
  }
}

const older = row('older', { updatedAt: '2026-10-27T08:00:00Z' })
const newer = row('newer', { updatedAt: '2026-10-28T08:00:00Z' })
const late = row('late', { variant: 'overdue', dueOn: '2026-10-15', updatedAt: '2026-10-20T08:00:00Z' })
const news = row('news', { type: 'conversation.activity', resourceType: 'conversation', resourceId: 'c1', actionable: false, answerIn: null, anchorId: null })
const seen = row('seen', { type: 'conversation.activity', resourceType: 'conversation', resourceId: 'c2', actionable: false, answerIn: null, anchorId: null, read: true, state: 'read' })

let lists: Partial<Record<InboxListFilter, UseInboxListResult>>
const serve = (filter: InboxListFilter, items: InboxItemView[], overrides: Partial<UseInboxListResult> = {}): UseInboxListResult =>
  (lists[filter] = hook(items, { counts: { requests: 3, news: 0, unread: 1, later: 0 }, ...overrides }))
const ids = (): (string | null)[] => screen.getAllByTestId('inbox-entry').map((entry) => entry.getAttribute('data-item-id'))
const current = (): string | null | undefined =>
  screen.getAllByTestId('inbox-entry').find((entry) => entry.getAttribute('aria-current') === 'true')?.getAttribute('data-item-id')

const annotation = (documentId: string, id: string): AnnotationView =>
  ({ id, documentId, number: 4, page: 1, shape: 'point', x: 0.5, y: 0.5, w: null, h: null, status: 'open', onCurrentRevision: true, revisionNumber: 1, body: `Body of ${id}`, mentions: [], replies: [] }) as unknown as AnnotationView
const markClient = (): InboxMarkClient => ({
  reply: vi.fn(async (documentId: string, id: string) => ({ annotation: annotation(documentId, id), replyId: 'r1', wake: 'none' }) as never),
  update: vi.fn(async () => ({}) as never),
})
const onDocument = (id: string, documentId: string, overrides: Partial<InboxItemView> = {}): InboxItemView =>
  row(id, { resourceId: documentId, href: `/app/projects/p1/files?doc=${documentId}&review=1&mark=mark-${id}`, ...overrides })
const followTheUrl = (): void => {
  router.replace.mockImplementation((url: string) => {
    page.search = url.split('?')[1] ?? ''
  })
}

const pressUndo = (): void => {
  const { action } = vi.mocked(toast).mock.calls.at(-1)?.[1] ?? {}
  if (!action || typeof action !== 'object' || !('onClick' in action)) throw new Error('the toast offers no undo')
  act(() => action.onClick(new MouseEvent('click') as never))
}

beforeEach(() => {
  page.search = ''
  lists = {}
  router.replace.mockImplementation(() => {})
  vi.mocked(useInboxList).mockImplementation((_enabled, filter) => lists[filter] ?? hook([]))
  vi.mocked(getAnnotation).mockImplementation(async (documentId, id) => annotation(documentId, id))
})
afterEach(() => vi.clearAllMocks())

describe('InboxWorkspace', () => {
  test('has the four places as tabs, and opens on what waits on the reader', () => {
    serve('requests', [older])
    render(<InboxWorkspace />)
    expect(screen.getByTestId('inbox-tab-waiting')).toHaveTextContent('To do')
    expect(screen.getByTestId('inbox-tab-news')).toHaveTextContent('Updates')
    expect(screen.getByTestId('inbox-tab-later')).toHaveTextContent('Later')
    expect(screen.getByTestId('inbox-tab-done')).toHaveTextContent('Done')
    expect(useInboxList).toHaveBeenCalledWith(true, 'requests')
  })

  test('shows the newest entry beside the list before anything is picked, and leaves it unread', async () => {
    const list = serve('requests', [older, newer])
    render(<InboxWorkspace />)
    expect(screen.getAllByTestId('inbox-entry')[0]).toHaveAttribute('aria-current', 'true')
    expect(await within(screen.getByTestId('inbox-opened')).findByText('Body of mark-newer')).toBeInTheDocument()
    expect(getAnnotation).toHaveBeenCalledWith('doc-eg', 'mark-newer')
    expect(list.markRead).not.toHaveBeenCalled()
    expect(router.replace).not.toHaveBeenCalled()
  })

  test('keeps overdue entries on top, and the newest first below them', () => {
    serve('requests', [older, late, newer])
    render(<InboxWorkspace />)
    expect(ids()).toEqual(['late', 'newer', 'older'])
  })

  test('picking an entry puts it in the URL and marks an unread one read', async () => {
    const list = serve('requests', [newer])
    render(<InboxWorkspace />)
    await userEvent.click(screen.getByTestId('inbox-entry'))
    expect(router.replace).toHaveBeenCalledWith('/app/inbox?item=newer', { scroll: false })
    expect(list.markRead).toHaveBeenCalledWith(['newer'])
  })

  test('leaves an entry the reader has read as it is, and opens the one the URL names beside the list', async () => {
    page.search = 'tab=news&item=seen'
    const list = serve('news', [seen])
    render(<InboxWorkspace />)
    expect(screen.getByTestId('inbox-entry')).toHaveAttribute('aria-current', 'true')
    expect(within(screen.getByTestId('inbox-opened')).getByTestId('inbox-opened-go')).toHaveAttribute('href', seen.href)
    await userEvent.click(screen.getByTestId('inbox-entry'))
    expect(list.markRead).not.toHaveBeenCalled()
  })

  test('says how much waits and how much news is unread, and what is on its way out no longer counts', async () => {
    page.search = 'tab=news'
    serve('news', [{ ...news, updatedAt: '2026-10-30T08:00:00Z' }, seen], { counts: { requests: 6, news: 2, unread: 1, later: 0 } })
    render(<InboxWorkspace />)
    expect(ids()).toEqual(['news', 'seen'])
    expect(screen.getByTestId('inbox-tab-count-news')).toHaveTextContent('1 unread')
    expect(screen.getByTestId('inbox-tab-count-waiting')).toHaveTextContent('6')
    await userEvent.click(screen.getByTestId('inbox-opened-done'))
    expect(ids()).toHaveLength(1)
    expect(screen.queryByTestId('inbox-tab-count-news')).toBeNull()
  })

  test('finishes all the updates with one press and can take it back; what is to do has no such press', async () => {
    serve('requests', [newer])
    const { unmount } = render(<InboxWorkspace />)
    expect(screen.queryByTestId('inbox-news-finish')).toBeNull()
    unmount()

    page.search = 'tab=news'
    const list = serve('news', [news, seen])
    render(<InboxWorkspace />)
    await userEvent.click(screen.getByTestId('inbox-news-finish'))
    expect(list.archiveNews).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(toast).toHaveBeenCalledWith('All updates done.', expect.anything()))
    pressUndo()
    expect(list.unarchiveAll).toHaveBeenCalledWith('2026-11-24T10:00:00.000Z')
  })

  describe('where one pane fits', () => {
    const matchMedia = window.matchMedia
    beforeEach(() => {
      window.matchMedia = ((query: string) => ({ matches: query === '(width < 64rem)', media: query, addEventListener: () => {}, removeEventListener: () => {} })) as never
      router.push.mockImplementation((url: string) => {
        page.search = url.split('?')[1] ?? ''
      })
    })
    afterEach(() => {
      window.matchMedia = matchMedia
      router.push.mockReset()
    })

    test('shows the list alone, opens an entry as a page of its own, and goes back to the entry in the list', async () => {
      serve('requests', [newer, older])
      const view = render(<InboxWorkspace />)
      expect(screen.queryByTestId('inbox-opened-entry')).toBeNull()
      expect(current()).toBeUndefined()

      await userEvent.click(screen.getAllByTestId('inbox-entry')[1]!)
      expect(router.push).toHaveBeenCalledWith('/app/inbox?item=older', { scroll: false })
      view.rerender(<InboxWorkspace />)
      expect(screen.getByTestId('inbox-opened-entry')).toBeInTheDocument()
      const back = screen.getByTestId('inbox-back-to-list')
      expect(back).toHaveFocus()

      await userEvent.click(back)
      expect(router.back).toHaveBeenCalledTimes(1)
      page.search = ''
      view.rerender(<InboxWorkspace />)
      expect(screen.queryByTestId('inbox-opened-entry')).toBeNull()
      expect(screen.getAllByTestId('inbox-entry')[1]).toHaveFocus()
    })

    test('an entry opened by its address goes back to the list, and archiving it does not open the next', async () => {
      page.search = 'item=newer'
      const list = serve('requests', [newer, older])
      render(<InboxWorkspace />)
      await userEvent.click(screen.getByTestId('inbox-opened-done'))
      expect(router.back).not.toHaveBeenCalled()
      expect(router.replace).toHaveBeenLastCalledWith('/app/inbox', { scroll: false })
      expect(list.markRead).not.toHaveBeenCalled()
    })
  })

  test('changing the tab goes to that tab and lets go of the opened entry', async () => {
    page.search = 'item=newer'
    serve('requests', [newer])
    render(<InboxWorkspace />)
    await userEvent.click(screen.getByTestId('inbox-tab-done'))
    expect(router.replace).toHaveBeenCalledWith('/app/inbox?tab=done', { scroll: false })
  })

  test('a kept link to the archive opens what is done, in the order it was finished', () => {
    page.search = 'tab=archived'
    serve('done', [{ ...older, archived: true, doneAt: '2026-12-02T08:00:00Z' }, { ...newer, archived: true, doneAt: '2026-12-01T08:00:00Z' }])
    render(<InboxWorkspace />)
    expect(ids()).toEqual(['older', 'newer'])
  })

  test('H asks until when, and the item leaves with an undo that brings it back', async () => {
    page.search = 'item=newer'
    const list = serve('requests', [newer, older])
    render(<InboxWorkspace />)
    await userEvent.keyboard('h')
    await userEvent.click(await screen.findByTestId('inbox-later-tomorrow'))
    const until = new Date(vi.mocked(list.snooze).mock.calls[0]![1])
    expect(vi.mocked(list.snooze).mock.calls[0]![0]).toBe('newer')
    expect([until.getHours(), until.getMinutes()]).toEqual([8, 0])
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^Comes back: tomorrow/), expect.anything()))
    pressUndo()
    expect(list.unsnooze).toHaveBeenCalledWith('newer')
  })

  test('an entry is finished from its row without being opened, and a request put away says it is still open', async () => {
    page.search = 'item=newer'
    const chat = row('chat', { type: 'mention.requested', resourceType: 'conversation', resourceId: 'c9', anchorId: null, answerIn: null, updatedAt: '2026-10-01T08:00:00Z' })
    serve('requests', [newer, chat])
    render(<InboxWorkspace />)
    await userEvent.click(screen.getAllByTestId('inbox-entry-done')[1]!)
    expect(ids()).toEqual(['newer'])
    expect(router.replace).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledWith('Done.', expect.objectContaining({ description: 'The request itself stays open until it is answered.' }))
  })

  test('an annotation someone else closed first is put away instead of failing', async () => {
    const marks = markClient()
    vi.mocked(marks.update).mockRejectedValue(new AnnotationRequestError(409, 'CONFLICT', 'changed'))
    const list = serve('requests', [onDocument('x', 'doc-1')])
    const view = render(<InboxWorkspace markClient={marks} />)
    await userEvent.click(await screen.findByTestId('inbox-opened-done'))
    view.unmount()
    await waitFor(() => expect(list.archive).toHaveBeenCalledWith('x'))
  })

  test('an empty tab says so across the whole width, with no opened pane beside it', () => {
    serve('requests', [], { counts: { requests: 0, news: 0, unread: 0, later: 0 } })
    render(<InboxWorkspace />)
    expect(screen.getByTestId('inbox-entries')).toHaveTextContent('Nothing to do')
    expect(screen.queryByTestId('inbox-opened')).not.toBeInTheDocument()
    expect(screen.queryByTestId('inbox-show-news')).not.toBeInTheDocument()
  })

  test('leads on to the unread updates when nothing is to do', () => {
    serve('requests', [], { counts: { requests: 0, news: 2, unread: 2, later: 0 } })
    render(<InboxWorkspace />)
    expect(screen.getByTestId('inbox-show-news')).toHaveTextContent('Show 2 updates')
  })

  test('J steps to the next entry, U marks the opened one unread again, E finishes it', async () => {
    page.search = 'item=newer'
    const list = serve('requests', [{ ...newer, read: true }, older])
    render(<InboxWorkspace />)

    await userEvent.keyboard('u')
    expect(list.markUnread).toHaveBeenCalledWith(['newer'])

    await userEvent.keyboard('j')
    expect(router.replace).toHaveBeenCalledWith('/app/inbox?item=older', { scroll: false })

    await userEvent.keyboard('e')
    expect(ids()).toEqual(['older'])
  })

  test('an annotation assigned to the reader can be marked as done from the opened entry, and opens in the document', async () => {
    serve('requests', [{ ...newer, type: 'annotation.assigned_to_you', answerIn: 'row', anchorId: 'mark-1', href: '/app/projects/p1/files/d1?mark=mark-1' }])
    render(<InboxWorkspace />)
    expect(await screen.findByTestId('inbox-opened-done')).toHaveTextContent('Done')
    expect(screen.getByTestId('inbox-opened-go')).toHaveTextContent('Open in the document')
  })

  test('finishing the opened entry opens the one that slides into its place', async () => {
    followTheUrl()
    page.search = 'item=b'
    const list = serve('requests', [
      onDocument('a', 'doc-1', { updatedAt: '2026-10-29T08:00:00Z' }),
      onDocument('b', 'doc-2', { updatedAt: '2026-10-28T08:00:00Z' }),
      onDocument('c', 'doc-3', { updatedAt: '2026-10-27T08:00:00Z' }),
    ])
    render(<InboxWorkspace />)
    await userEvent.click(screen.getByTestId('inbox-opened-done'))
    expect(router.replace).toHaveBeenLastCalledWith('/app/inbox?item=c', { scroll: false })
    expect(list.markRead).toHaveBeenCalledWith(['c'])
    expect(ids()).toEqual(['a', 'c'])
    expect(current()).toBe('c')
  })

  test('marking the opened entry done holds the write for the undo, and opens the next mark on the same document', async () => {
    followTheUrl()
    page.search = 'item=x'
    const marks = markClient()
    const list = serve('requests', [
      onDocument('x', 'doc-1', { updatedAt: '2026-10-29T08:00:00Z' }),
      onDocument('y', 'doc-2', { updatedAt: '2026-10-28T08:00:00Z' }),
      onDocument('z', 'doc-1', { updatedAt: '2026-10-27T08:00:00Z' }),
    ])
    const view = render(<InboxWorkspace markClient={marks} />)
    await userEvent.click(await screen.findByTestId('inbox-opened-done'))

    expect(router.replace).toHaveBeenLastCalledWith('/app/inbox?item=z', { scroll: false })
    expect(ids()).toEqual(['y', 'z'])
    expect(current()).toBe('z')
    expect(toast).toHaveBeenCalledWith('Annotation resolved.', expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) }))
    expect(marks.update).not.toHaveBeenCalled()

    view.unmount()
    await waitFor(() => expect(marks.update).toHaveBeenCalledWith('doc-1', 'mark-x', { status: 'resolved', expectedStatus: 'open' }))
    await waitFor(() => expect(list.refresh).toHaveBeenCalled())
  })

  test('„Undo“ on the toast brings the resolved entry back and writes nothing', async () => {
    const marks = markClient()
    serve('requests', [onDocument('x', 'doc-1')])
    const view = render(<InboxWorkspace markClient={marks} />)
    await userEvent.click(await screen.findByTestId('inbox-opened-done'))
    expect(screen.queryByTestId('inbox-entry')).not.toBeInTheDocument()

    const { action } = vi.mocked(toast).mock.calls.at(-1)?.[1] ?? {}
    if (!action || typeof action !== 'object' || !('onClick' in action)) throw new Error('the toast offers no undo')
    act(() => action.onClick(new MouseEvent('click') as never))
    expect(ids()).toEqual(['x'])
    view.unmount()
    expect(marks.update).not.toHaveBeenCalled()
  })

  const hideTab = async (): Promise<void> => {
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
    hidden.mockRestore()
  }

  test('„Undo“ reopens a mark already resolved because the tab was hidden, though its entry has left the list', async () => {
    const marks = markClient()
    serve('requests', [onDocument('x', 'doc-1')])
    const view = render(<InboxWorkspace markClient={marks} />)
    await userEvent.click(await screen.findByTestId('inbox-opened-done'))
    await hideTab()
    expect(marks.update).toHaveBeenCalledTimes(1)
    serve('requests', [])
    view.rerender(<InboxWorkspace markClient={marks} />)
    pressUndo()
    await waitFor(() => expect(marks.update).toHaveBeenLastCalledWith('doc-1', 'mark-x', { status: 'open', expectedStatus: 'resolved' }))
  })

  test('„Undo“ takes an entry out of the archive again after the page was left', async () => {
    const list = serve('requests', [onDocument('x', 'doc-1', { type: 'annotation.mentioned' })])
    const view = render(<InboxWorkspace markClient={markClient()} />)
    await screen.findByTestId('inbox-opened-done')
    await userEvent.keyboard('e')
    view.unmount()
    expect(list.archive).toHaveBeenCalledWith('x')
    pressUndo()
    await waitFor(() => expect(list.unarchive).toHaveBeenCalledWith('x'))
  })

  test('an answered question of the agent leaves „To do“, and the next entry opens', async () => {
    followTheUrl()
    page.search = 'item=ask'
    const marks = markClient()
    const list = serve('requests', [
      onDocument('ask', 'doc-1', { type: 'agent.asks_you', actorName: null, actorUserId: null, updatedAt: '2026-10-29T08:00:00Z' }),
      onDocument('other', 'doc-2', { updatedAt: '2026-10-28T08:00:00Z' }),
    ])
    render(<InboxWorkspace markClient={marks} />)
    await userEvent.type(await screen.findByTestId('inbox-opened-reply'), 'Ja, 1,00 m.')
    await userEvent.click(screen.getByTestId('inbox-opened-reply-send'))

    await waitFor(() => expect(ids()).toEqual(['other']))
    expect(marks.reply).toHaveBeenCalledWith('doc-1', 'mark-ask', { body: 'Ja, 1,00 m.' })
    expect(router.replace).toHaveBeenLastCalledWith('/app/inbox?item=other', { scroll: false })
    expect(list.refresh).toHaveBeenCalled()
  })

  test('an answered assignment stays where it waits: answering is not resolving', async () => {
    const marks = markClient()
    serve('requests', [onDocument('task', 'doc-1'), onDocument('other', 'doc-2', { updatedAt: '2026-10-28T08:00:00Z' })])
    render(<InboxWorkspace markClient={marks} />)
    await userEvent.type(await screen.findByTestId('inbox-opened-reply'), 'Ist bestellt.')
    await userEvent.click(screen.getByTestId('inbox-opened-reply-send'))

    await waitFor(() => expect(marks.reply).toHaveBeenCalled())
    expect(ids()).toEqual(['task', 'other'])
    expect(router.replace).not.toHaveBeenCalled()
  })

  test('R puts the cursor in the reply box', async () => {
    serve('requests', [onDocument('x', 'doc-1')])
    render(<InboxWorkspace markClient={markClient()} />)
    const reply = await screen.findByTestId('inbox-opened-reply')
    await userEvent.keyboard('r')
    expect(reply).toHaveFocus()
  })
})
