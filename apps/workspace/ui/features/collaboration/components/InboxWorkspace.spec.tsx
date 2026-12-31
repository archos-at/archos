import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { usePhoneBarPlace } from '@/components/shell/phone-bar-actions'
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@/test-utils'
import { AnnotationRequestError, getAnnotation } from '@/lib/annotations/client'
import { PRODUCT_NAME } from '@/lib/brand'
import type { AnnotationView } from '@/lib/annotations/types'
import type { InboxItemView, InboxListFilter } from '@/lib/inbox/types'

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }))
vi.mock('../hooks/use-inbox', () => ({ useInboxList: vi.fn(), useInboxBadge: vi.fn() }))
vi.mock('@/lib/annotations/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/annotations/client')>()),
  getAnnotation: vi.fn(),
}))
vi.mock('../hooks/use-waiting-on', async (importOriginal) => ({ ...(await importOriginal<typeof import('../hooks/use-waiting-on')>()), useWaitingOn: vi.fn() }))
vi.mock('@/lib/assignments/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/assignments/client')>()),
  listAssignmentCandidates: vi.fn(),
}))
vi.mock('@/features/uploads', () => ({
  UploadPane: ({ batchId }: { batchId: string }) => <div data-testid="upload-pane">{batchId}</div>,
  UploadReportLines: () => null,
  useArrivingUploads: vi.fn(),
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

import type { ArrivingUpload } from '@/adapters/api/upload-batches-client'
import { useArrivingUploads } from '@/features/uploads'
import { listAssignmentCandidates } from '@/lib/assignments/client'
import { useInboxList, type UseInboxListResult } from '../hooks/use-inbox'
import { useWaitingOn } from '../hooks/use-waiting-on'
import type { InboxIssueClient } from '../hooks/use-inbox-issue'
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
  askedBy: 'u-anna',
  askedByName: 'Anna Weber',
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
  matterKey: `matter-${id}`,
  ...overrides,
})

function hook(items: InboxItemView[], overrides: Partial<UseInboxListResult> = {}): UseInboxListResult {
  return {
    items,
    counts: { requests: 0, news: 0, unread: 0, later: 0 },
    loading: false,
    error: false,
    refresh: vi.fn(),
    hasMore: false,
    loadingMore: false,
    loadMoreFailed: false,
    loadMore: vi.fn(),
    markRead: vi.fn(async () => {}),
    markUnread: vi.fn(async () => {}),
    archiveMany: vi.fn(async () => '2026-11-24T10:00:00.000Z'),
    snooze: vi.fn(async () => true),
    unsnooze: vi.fn(async () => true),
    unarchiveAll: vi.fn(async () => true),
    archive: vi.fn(async () => true),
    unarchive: vi.fn(async () => true),
    ...overrides,
  }
}

const older = row('older', { updatedAt: '2026-10-27T08:00:00Z' })
const newer = row('newer', { updatedAt: '2026-10-28T08:00:00Z' })
const news = row('news', { type: 'conversation.activity', resourceType: 'conversation', resourceId: 'c1', actionable: false, answerIn: null, anchorId: null })
const seen = row('seen', { type: 'conversation.activity', resourceType: 'conversation', resourceId: 'c2', actionable: false, answerIn: null, anchorId: null, read: true, state: 'read' })

let lists: Partial<Record<InboxListFilter, UseInboxListResult>>
const serve = (filter: InboxListFilter, items: InboxItemView[], overrides: Partial<UseInboxListResult> = {}): UseInboxListResult =>
  (lists[filter] = hook(items, { counts: { requests: 3, news: 0, unread: 1, later: 0 }, ...overrides }))
const ids = (): (string | null)[] => screen.getAllByTestId('inbox-entry').map((entry) => entry.getAttribute('data-item-id'))
const current = (): string | null | undefined =>
  screen.getAllByTestId('inbox-entry').find((entry) => entry.getAttribute('aria-current') === 'true')?.getAttribute('data-item-id')

const newsIds = (): (string | null)[] => screen.queryAllByTestId('inbox-news-entry').map((entry) => entry.getAttribute('data-item-id'))
const arriving: ArrivingUpload = { id: 'batch-1', scope: 'project', projectId: 'p1', projectName: 'Linzer Strasse housing', createdAt: '2026-10-29T08:00:00Z', sending: false, expected: 46, read: 31, failed: 2, held: 0 }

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
  vi.mocked(useArrivingUploads).mockReturnValue([])
  vi.mocked(useWaitingOn).mockReturnValue({ waiting: [], loading: false, failed: false, refresh: vi.fn(), remind: vi.fn() })
  vi.mocked(getAnnotation).mockImplementation(async (documentId, id) => annotation(documentId, id))
})
afterEach(() => vi.clearAllMocks())

describe('InboxWorkspace', () => {
  test('opens with who waits, longest first, each with what they asked, and the agent after the colleagues', () => {
    serve('requests', [
      row('young', { askedBy: 'u-lukas', askedByName: 'Lukas Berger', createdAt: '2026-10-29T08:00:00Z' }),
      row('old', { createdAt: '2026-10-20T08:00:00Z' }),
      row('agent', { type: 'agent.asks_you', askedBy: null, askedByName: null, createdAt: '2026-10-25T08:00:00Z' }),
    ])
    render(<InboxWorkspace />)
    expect(screen.getByTestId('inbox-standing')).toHaveTextContent('Three are waiting for you')
    expect(screen.getAllByTestId('inbox-asker').map((asker) => within(asker).getByRole('heading').textContent)).toEqual(['Anna Weber', 'Lukas Berger', PRODUCT_NAME])
    expect(ids()).toEqual(['old', 'young', 'agent'])
    expect(screen.getByTestId('inbox-list')).toHaveClass('md:pt-9')
  })

  test('two questions of one person are one who waits', () => {
    serve('requests', [older, newer])
    render(<InboxWorkspace />)
    expect(screen.getByTestId('inbox-standing')).toHaveTextContent('Anna Weber is waiting for you')
    expect(screen.getAllByTestId('inbox-asker')).toHaveLength(1)
  })

  test('the agent’s requests say their change, need no name above them, and one change asked in three chats is one row', () => {
    const ask = (id: string, names: string[], matterKey: string) =>
      row(id, {
        type: 'agent.proposal_waiting',
        variant: 'move',
        askedBy: null,
        askedByName: null,
        actorName: null,
        subject: `Chat ${id}`,
        updatedAt: id === 'd' ? '2026-10-27T08:00:00Z' : '2026-10-28T08:00:00Z',
        excerpt: null,
        matterKey,
        proposal: { operation: null, service: null, names, more: 0, to: 'Plans', words: null, turn: null, sameAs: matterKey },
      })
    serve('requests', [ask('a', ['Site plan.pdf'], 'change:1'), ask('b', ['Site plan.pdf'], 'change:1'), ask('c', ['Site plan.pdf'], 'change:1'), ask('d', ['Section.pdf'], 'change:2')])
    render(<InboxWorkspace />)
    expect(within(screen.getByTestId('inbox-askers')).queryByRole('heading')).toBeNull()
    const rows = screen.getAllByTestId('inbox-entry')
    expect(rows.map((entry) => within(entry).getByTestId('inbox-row-title').textContent)).toEqual(['Move to Plans: Site plan.pdf', 'Move to Plans: Section.pdf'])
    expect(rows[0]).toHaveTextContent('3')
    expect(rows[1]).toHaveTextContent('Chat d, Linzer Strasse housing')
  })

  test('opens the first request beside the list before anything is picked, and leaves it unread', async () => {
    const list = serve('requests', [newer, older])
    render(<InboxWorkspace />)
    expect(screen.getAllByTestId('inbox-entry')[0]).toHaveAttribute('aria-current', 'true')
    expect(await within(screen.getByTestId('inbox-pane')).findByText('Body of mark-newer')).toBeInTheDocument()
    expect(list.markRead).not.toHaveBeenCalled()
    expect(router.replace).not.toHaveBeenCalled()
  })

  test('picking an entry puts it in the URL and marks an unread one read', async () => {
    const list = serve('requests', [newer])
    render(<InboxWorkspace />)
    await userEvent.click(screen.getByTestId('inbox-entry'))
    expect(router.replace).toHaveBeenCalledWith('/app/inbox?item=newer', { scroll: false })
    expect(list.markRead).toHaveBeenCalledWith(['newer'])
  })

  test('tells what came in below those who wait: uploads being read with how far they are, then the news', async () => {
    vi.mocked(useArrivingUploads).mockReturnValue([arriving])
    serve('requests', [newer])
    serve('news', [news])
    render(<InboxWorkspace />)
    expect(screen.getByTestId('inbox-came-in')).toHaveTextContent('46 files are being read, 1 update')
    expect(screen.getByTestId('inbox-arriving')).toHaveTextContent('33 of 46')
    expect(screen.getByTestId('inbox-arriving')).toHaveTextContent('2 not readable')
    expect(newsIds()).toEqual(['news'])
    await userEvent.click(screen.getByTestId('inbox-arriving-entry'))
    expect(router.replace).toHaveBeenCalledWith('/app/inbox?item=batch-1', { scroll: false })
  })

  test('counts the files of every running upload together, sent and read apart', () => {
    vi.mocked(useArrivingUploads).mockReturnValue([arriving, { ...arriving, id: 'batch-2', expected: 4 }, { ...arriving, id: 'batch-3', sending: true, expected: 12 }])
    serve('requests', [newer])
    serve('news', [])
    render(<InboxWorkspace />)
    expect(screen.getByTestId('inbox-came-in')).toHaveTextContent('12 files are being uploaded, 50 files are being read')
  })

  test('an upload the address names stands in the pane with its report', () => {
    page.search = 'item=batch-1'
    vi.mocked(useArrivingUploads).mockReturnValue([arriving])
    serve('requests', [newer])
    render(<InboxWorkspace />)
    expect(screen.getByTestId('upload-pane')).toHaveTextContent('batch-1')
    expect(screen.queryByTestId('inbox-opened-entry')).toBeNull()
    expect(current()).toBeUndefined()
  })

  test('says that nobody waits, and opens the newest thing that came in instead', () => {
    serve('requests', [])
    serve('news', [news])
    render(<InboxWorkspace />)
    expect(screen.getByTestId('inbox-standing')).toHaveTextContent('Nobody is waiting for you')
    expect(screen.getByTestId('inbox-nobody-waits')).toBeInTheDocument()
    expect(screen.getByTestId('inbox-news-entry')).toHaveAttribute('aria-current', 'true')
  })

  test('says once that the inbox did not load, and one press reads every failed part again', async () => {
    const reread = vi.fn()
    vi.mocked(useWaitingOn).mockReturnValue({ waiting: [], loading: false, failed: true, refresh: reread, remind: vi.fn() })
    const requests = serve('requests', [], { error: true })
    const happened = serve('news', [], { error: true })
    render(<InboxWorkspace />)

    expect(screen.getAllByText('Your inbox could not be loaded.')).toHaveLength(1)
    expect(screen.queryByTestId('inbox-changed')).toBeNull()
    expect(screen.queryByTestId('inbox-waiting')).toBeNull()

    await userEvent.click(screen.getByTestId('load-error-retry'))
    expect(requests.refresh).toHaveBeenCalledTimes(1)
    expect(happened.refresh).toHaveBeenCalledTimes(1)
    expect(reread).toHaveBeenCalledTimes(1)
  })

  test('a shelf that did not load offers the same way again', async () => {
    page.search = 'tab=later'
    const later = serve('later', [], { error: true })
    render(<InboxWorkspace />)

    await userEvent.click(screen.getByTestId('load-error-retry'))
    expect(later.refresh).toHaveBeenCalledTimes(1)
  })

  test('a list that did not load is not one to keep still, so what a retry reads is there at once', async () => {
    serve('requests', [], { error: true })
    serve('news', [], { error: true })
    const view = render(<InboxWorkspace />)
    await userEvent.click(screen.getByTestId('load-error-retry'))

    serve('requests', [newer])
    serve('news', [news])
    view.rerender(<InboxWorkspace />)

    expect(ids()).toEqual(['newer'])
    expect(newsIds()).toEqual(['news'])
    expect(screen.queryByTestId('inbox-show-waiting')).toBeNull()
  })

  test('with nothing at all the pane says so', () => {
    serve('requests', [])
    render(<InboxWorkspace />)
    expect(screen.getByTestId('inbox-pane')).toHaveTextContent('All seen. What comes in next opens here.')
  })

  test('shows each part only once the one above it is there, so none moves when one arrives late', () => {
    vi.mocked(useWaitingOn).mockReturnValue({ waiting: [], loading: true, failed: false, refresh: vi.fn(), remind: vi.fn() })
    vi.mocked(useArrivingUploads).mockReturnValue(null)
    serve('requests', [], { loading: true })
    serve('news', [news])
    const view = render(<InboxWorkspace />)
    const parts = (): string[] => ['inbox-askers', 'inbox-changed', 'inbox-news-block', 'inbox-shelf-later'].filter((id) => screen.queryByTestId(id))
    expect(parts()).toEqual([])
    expect(screen.queryByTestId('inbox-opened-entry')).toBeNull()

    serve('requests', [newer])
    view.rerender(<InboxWorkspace />)
    expect(parts()).toEqual(['inbox-askers', 'inbox-changed'])

    vi.mocked(useArrivingUploads).mockReturnValue([])
    view.rerender(<InboxWorkspace />)
    expect(parts()).toEqual(['inbox-askers', 'inbox-changed', 'inbox-news-block'])

    vi.mocked(useWaitingOn).mockReturnValue({ waiting: [], loading: false, failed: true, refresh: vi.fn(), remind: vi.fn() })
    view.rerender(<InboxWorkspace />)
    expect(parts()).toEqual(['inbox-askers', 'inbox-changed', 'inbox-news-block', 'inbox-shelf-later'])
  })

  test('the offer to be notified, which comes late, has nothing below it', () => {
    render(<InboxWorkspace offer={<p>Offer</p>} />)
    const footer = screen.getByText('Offer').parentElement!
    expect(footer.lastElementChild).toBe(screen.getByText('Offer'))
    expect(footer).toContainElement(screen.getByTestId('inbox-shelf-later'))
  })

  describe('while somebody points at the list', () => {
    const urgent = row('urgent', { askedBy: 'u-lukas', askedByName: 'Lukas Berger', createdAt: '2026-10-01T08:00:00Z', updatedAt: '2026-10-30T08:00:00Z' })
    const fresh = row('fresh', { ...news, id: 'fresh', matterKey: 'matter-fresh', updatedAt: '2026-10-30T09:00:00Z' })

    test('what comes in waits in a line that is always there, and comes in once the pointer leaves', async () => {
      const user = userEvent.setup()
      serve('requests', [newer, older])
      serve('news', [news])
      const view = render(<InboxWorkspace />)
      const line = screen.getByTestId('inbox-arrivals')
      await user.hover(screen.getAllByTestId('inbox-entry')[0]!)

      serve('requests', [urgent, newer, older])
      serve('news', [fresh, news])
      view.rerender(<InboxWorkspace />)
      expect(ids()).toEqual(['newer', 'older'])
      expect(newsIds()).toEqual(['news'])
      expect(screen.getByTestId('inbox-standing')).toHaveTextContent('Anna Weber is waiting for you')
      expect(within(line).getByTestId('inbox-show-waiting')).toHaveTextContent('Show 2 new entries')

      await user.hover(screen.getByTestId('inbox-pane'))
      expect(ids()).toEqual(['urgent', 'newer', 'older'])
      expect(newsIds()).toEqual(['fresh', 'news'])
      expect(screen.getByTestId('inbox-arrivals')).toBe(line)
      expect(screen.queryByTestId('inbox-show-waiting')).toBeNull()
    })

    test('a press on that line shows it at once, and the cursor stands at the new standing', async () => {
      const user = userEvent.setup()
      serve('requests', [newer])
      const view = render(<InboxWorkspace />)
      await user.hover(screen.getByTestId('inbox-entry'))
      serve('requests', [urgent, newer])
      view.rerender(<InboxWorkspace />)
      fireEvent.click(screen.getByTestId('inbox-show-waiting'))
      expect(ids()).toEqual(['urgent', 'newer'])
      expect(screen.getByTestId('inbox-standing')).toHaveFocus()
      expect(screen.queryByTestId('inbox-show-waiting')).toBeNull()
    })

    test('an entry that changes keeps its place, one that is dealt with goes, and older ones load in', async () => {
      const user = userEvent.setup()
      serve('news', [news, { ...seen, updatedAt: '2026-10-28T08:00:00Z' }], { hasMore: true })
      const view = render(<InboxWorkspace />)
      await user.hover(screen.getAllByTestId('inbox-news-entry')[0]!)
      serve('news', [{ ...seen, updatedAt: '2026-10-30T08:00:00Z' }, news, row('older-news', { ...news, id: 'older-news', matterKey: 'matter-older-news', updatedAt: '2026-10-20T08:00:00Z' })])
      view.rerender(<InboxWorkspace />)
      expect(newsIds()).toEqual(['news', 'seen', 'older-news'])
      serve('news', [{ ...seen, updatedAt: '2026-10-30T08:00:00Z' }])
      view.rerender(<InboxWorkspace />)
      expect(newsIds()).toEqual(['seen'])
    })
  })

  test('a request that comes in does not replace the entry that opened by itself', async () => {
    serve('requests', [newer])
    const view = render(<InboxWorkspace />)
    expect(await screen.findByText('Body of mark-newer')).toBeInTheDocument()
    serve('requests', [row('first', { askedBy: 'u-lukas', askedByName: 'Lukas Berger', createdAt: '2026-10-01T08:00:00Z' }), newer])
    view.rerender(<InboxWorkspace />)
    expect(ids()).toEqual(['first', 'newer'])
    expect(current()).toBe('newer')
  })

  test('puts away the news it showed with one press and can take it back', async () => {
    serve('requests', [newer])
    const list = serve('news', [news, seen])
    render(<InboxWorkspace />)
    await userEvent.click(screen.getByTestId('inbox-news-finish'))
    expect(list.archiveMany).toHaveBeenCalledTimes(1)
    expect([...vi.mocked(list.archiveMany).mock.calls[0]![0]].sort()).toEqual(['news', 'seen'])
    await waitFor(() => expect(toast).toHaveBeenCalled())
    pressUndo()
    expect(list.unarchiveAll).toHaveBeenCalledWith('2026-11-24T10:00:00.000Z')
  })

  test('the one who asked is told the day: putting it off says so before the day is picked', async () => {
    page.search = 'item=newer'
    serve('requests', [newer])
    render(<InboxWorkspace viewerId="u-me" />)
    expect(screen.getByTestId('inbox-opened-later')).toHaveTextContent('Say by when')
    await userEvent.click(screen.getByTestId('inbox-opened-later'))
    expect(await screen.findByTestId('inbox-later-menu')).toHaveTextContent('Anna Weber sees the day you pick.')
  })

  test('passes an assignment on to a colleague, and it leaves the reader’s inbox', async () => {
    vi.mocked(listAssignmentCandidates).mockResolvedValue([{ userId: 'u-me', name: 'Me' }, { userId: 'u-jakob', name: 'Jakob Huber' }] as never)
    const marks = markClient()
    const list = serve('requests', [newer, older])
    render(<InboxWorkspace viewerId="u-me" markClient={marks} />)
    await userEvent.click(await screen.findByTestId('inbox-pass-on'))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Jakob Huber' }))
    expect(screen.queryByRole('menuitem', { name: 'Me' })).toBeNull()
    expect(marks.update).toHaveBeenCalledWith('doc-eg', 'mark-newer', { assigneeUserId: 'u-jakob' })
    await waitFor(() => expect(ids()).toEqual(['older']))
    expect(list.refresh).toHaveBeenCalled()
  })

  test('says that the colleagues could not be loaded, and asks again the next time the menu is opened', async () => {
    vi.mocked(listAssignmentCandidates).mockRejectedValueOnce(new Error('offline')).mockResolvedValue([{ userId: 'u-jakob', name: 'Jakob Huber' }] as never)
    serve('requests', [newer])
    render(<InboxWorkspace viewerId="u-me" markClient={markClient()} />)
    await userEvent.click(await screen.findByTestId('inbox-pass-on'))
    expect(await screen.findByRole('menuitem')).toHaveTextContent('The people could not be loaded.')
    await userEvent.keyboard('{Escape}')
    await userEvent.click(screen.getByTestId('inbox-pass-on'))
    expect(await screen.findByRole('menuitem', { name: 'Jakob Huber' })).toBeInTheDocument()
  })

  test('a link to the updates goes to them once they are there, and only that once', () => {
    window.history.replaceState(null, '', '/app/inbox#inbox-changed')
    const goTo = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {})
    const updates = (): unknown[] => goTo.mock.contexts.filter((element) => (element as Element).id === 'inbox-changed')
    serve('requests', [], { loading: true })
    serve('news', [], { loading: true })
    const view = render(<InboxWorkspace />)
    serve('requests', [newer])
    view.rerender(<InboxWorkspace />)
    expect(updates()).toEqual([])
    serve('news', [news])
    view.rerender(<InboxWorkspace />)
    expect(updates()).toHaveLength(1)
    serve('requests', [newer], { loading: true })
    view.rerender(<InboxWorkspace />)
    serve('requests', [newer, older])
    view.rerender(<InboxWorkspace />)
    expect(updates()).toHaveLength(1)
    goTo.mockRestore()
    window.history.replaceState(null, '', '/')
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
      const back = screen.getByTestId('inbox-pane-back')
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

  test('on a phone the bar carries the one way back, first to the shelf and then to the inbox', async () => {
    const matchMedia = window.matchMedia
    window.matchMedia = ((query: string) => ({ matches: /width < (64|48)rem/.test(query), media: query, addEventListener: () => {}, removeEventListener: () => {} })) as never
    try {
      page.search = 'tab=later'
      serve('requests', [newer, older])
      const bar = renderHook(() => usePhoneBarPlace())
      render(<InboxWorkspace />)
      expect(bar.result.current?.title).toMatch(/^(Later|Später)$/)
      act(() => bar.result.current?.up.onSelect())
      expect(router.push).toHaveBeenLastCalledWith('/app/inbox', { scroll: false })
    } finally {
      window.matchMedia = matchMedia
    }
  })

  test('opening a shelf goes to it and lets go of the opened entry', async () => {
    page.search = 'item=newer'
    serve('requests', [newer])
    render(<InboxWorkspace />)
    await userEvent.click(screen.getByTestId('inbox-shelf-done'))
    expect(router.push).toHaveBeenCalledWith('/app/inbox?tab=done', { scroll: false })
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

  test('an annotation someone else closed first is put away instead of failing', async () => {
    const marks = markClient()
    vi.mocked(marks.update).mockRejectedValue(new AnnotationRequestError(409, 'CONFLICT', 'changed'))
    const list = serve('requests', [onDocument('x', 'doc-1')])
    const view = render(<InboxWorkspace markClient={marks} />)
    await userEvent.click(await screen.findByTestId('inbox-opened-done'))
    view.unmount()
    await waitFor(() => expect(list.archive).toHaveBeenCalledWith('x'))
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

  test('an open point from a chat is closed where it lives, not only put away here, and „Undo“ reopens it', async () => {
    const issue = { id: 'issue-1', projectId: 'p1', body: 'Shorten the escape route', status: 'open' }
    const issueClient = {
      read: vi.fn(async () => ({ issue, canChange: true, replies: [], answer: null, answerWithheld: false, chat: null })),
      reply: vi.fn(),
      update: vi.fn(async () => issue),
    } as unknown as InboxIssueClient
    const list = serve('requests', [row('x', { resourceType: 'project', resourceId: 'p1', anchorId: 'issue-1', href: '/app/projects/p1/open-points?issue=issue-1', variant: 'issue' })])
    render(<InboxWorkspace markClient={markClient()} issueClient={issueClient} />)
    await userEvent.click(await screen.findByTestId('inbox-opened-done'))
    expect(vi.mocked(toast).mock.calls.at(-1)?.[0]).toBe('Point resolved.')
    await hideTab()
    expect(issueClient.update).toHaveBeenLastCalledWith('p1', 'issue-1', { status: 'resolved', expectedStatus: 'open' })
    expect(list.archive).not.toHaveBeenCalled()
    pressUndo()
    await waitFor(() => expect(issueClient.update).toHaveBeenLastCalledWith('p1', 'issue-1', { status: 'open', expectedStatus: 'resolved' }))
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

  test('finishing an entry opens the one that stands below it, also where the server sorts otherwise', async () => {
    followTheUrl()
    const by = (id: string, actor: string, updatedAt: string) => onDocument(id, `doc-${id}`, { type: 'annotation.mentioned', actorName: actor, actorUserId: actor, updatedAt })
    serve('requests', [by('b2', 'Berta', '2026-10-29T08:00:00Z'), by('c1', 'Clara', '2026-10-28T08:00:00Z'), by('b1', 'Berta', '2026-10-27T08:00:00Z')])
    render(<InboxWorkspace markClient={markClient()} />)
    await screen.findByTestId('inbox-opened-done')
    const [first, second] = ids()
    await userEvent.click(document.querySelector(`[data-item-id="${first}"]`)!)
    await userEvent.keyboard('e')
    expect(router.replace).toHaveBeenLastCalledWith(`/app/inbox?item=${second}`, { scroll: false })
  })

  test('says when what was called done could not be written, and does not take back what never happened', async () => {
    const list = serve('requests', [onDocument('x', 'doc-1', { type: 'annotation.mentioned' })], { archive: vi.fn(async () => false) })
    render(<InboxWorkspace markClient={markClient()} />)
    await screen.findByTestId('inbox-opened-done')
    await userEvent.keyboard('e')
    await waitFor(() => expect(toast.error).toHaveBeenCalledExactlyOnceWith('That action could not be completed. Your inbox is unchanged. Please try again.'))
    pressUndo()
    await act(async () => {})
    expect(list.unarchive).not.toHaveBeenCalled()
  })

  test.each([
    ['done', 'e', { unarchive: vi.fn(async () => false) }],
    ['later', 'h', { unsnooze: vi.fn(async () => false) }],
  ])('says when an „Undo“ could not be written (%s)', async (_, key, refused) => {
    serve('requests', [onDocument('x', 'doc-1', { type: 'annotation.mentioned' })], refused)
    render(<InboxWorkspace markClient={markClient()} />)
    await screen.findByTestId('inbox-opened-done')
    await userEvent.keyboard(key)
    if (key === 'h') await userEvent.click(await screen.findByTestId('inbox-later-tomorrow'))
    else await hideTab()
    await waitFor(() => expect(toast).toHaveBeenCalled())
    pressUndo()
    await waitFor(() => expect(toast.error).toHaveBeenCalledExactlyOnceWith('That action could not be completed. Your inbox is unchanged. Please try again.'))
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
