import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { fireEvent, render, screen, within } from '@/test-utils'
import type { InboxItemView } from '@/lib/inbox/types'

vi.mock('../hooks/use-inbox', () => ({ useInboxList: vi.fn(), useInboxBadge: vi.fn() }))

const page = vi.hoisted(() => ({ pathname: '/app/projects/p1/chat' }))
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => page.pathname,
}))

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

import { useInboxBadge, useInboxList, type UseInboxListResult } from '../hooks/use-inbox'
import { FIRST_PLACE, landingPath } from '@/components/shell/landing'
import { InboxBell } from './InboxBell'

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
    archiveMany: vi.fn(async () => null),
    snooze: vi.fn(async () => true),
    unsnooze: vi.fn(async () => true),
    unarchiveAll: vi.fn(async () => true),
    archive: vi.fn(async () => true),
    unarchive: vi.fn(async () => true),
    ...overrides,
  }
}

const waiting = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, index) => row(id, { updatedAt: `2026-10-2${index}T08:00:00Z` }))

beforeEach(() => {
  page.pathname = '/app/projects/p1/chat'
  vi.mocked(useInboxBadge).mockReturnValue({ pending: 6, unread: 0 })
  vi.mocked(useInboxList).mockReturnValue(hook(waiting, { counts: { requests: 6, news: 9, unread: 3, later: 0 } }))
})
afterEach(() => vi.clearAllMocks())

describe('InboxBell', () => {
  test('a plain click opens a glance: who waits, their four oldest requests, the news count and the way to the page', async () => {
    render(<InboxBell />)
    await userEvent.click(screen.getByTestId('inbox-bell'))
    const glance = await screen.findByTestId('inbox-glance')
    expect(useInboxList).toHaveBeenCalledWith(true, 'requests')
    expect(screen.getByTestId('inbox-glance-head')).toHaveTextContent('Anna Weber is waiting for you')
    expect(within(glance).getAllByTestId('inbox-entry').map((entry) => entry.getAttribute('data-item-id'))).toEqual(['f', 'e', 'd', 'c'])
    expect(screen.getByTestId('inbox-glance-news')).toHaveTextContent('3 unread updates')
    expect(within(glance).getByRole('link', { name: 'Open inbox' })).toHaveAttribute('href', '/app/inbox')
    expect(router.push).not.toHaveBeenCalled()
  })

  test.each([
    [{ pending: 0, unread: 2 }, 'Inbox, 2 unread updates', true],
    [{ pending: 6, unread: 1 }, '6 people are waiting for you, 1 unread update', true],
    [{ pending: 6, unread: 0 }, '6 people are waiting for you', false],
    [{ pending: 0, unread: 0 }, 'Inbox', false],
  ])('shows the number for what waits and a dot for unread news (%o)', (counts, name, dot) => {
    vi.mocked(useInboxBadge).mockReturnValue(counts)
    render(<InboxBell />)
    expect(screen.getByTestId('inbox-bell')).toHaveAccessibleName(name)
    expect(screen.queryAllByLabelText(/^\d+ unread updates?$/)).toHaveLength(dot ? 1 : 0)
    if (counts.pending === 0) expect(screen.queryByTestId('inbox-badge')).toBeNull()
  })

  test('says nothing of news once all of it was read', async () => {
    vi.mocked(useInboxList).mockReturnValue(hook(waiting, { counts: { requests: 6, news: 9, unread: 0, later: 0 } }))
    render(<InboxBell />)
    await userEvent.click(screen.getByTestId('inbox-bell'))
    await screen.findByTestId('inbox-glance')
    expect(screen.queryByTestId('inbox-glance-news')).toBeNull()
  })

  test('does not call an inbox empty that could not be loaded', async () => {
    vi.mocked(useInboxList).mockReturnValue(hook([], { error: true }))
    render(<InboxBell />)
    await userEvent.click(screen.getByTestId('inbox-bell'))
    const glance = await screen.findByTestId('inbox-glance')
    expect(glance).toHaveTextContent('Your inbox could not be loaded.')
    expect(glance).not.toHaveTextContent('Nobody is waiting for you')
  })

  test.each(['inbox-glance-open', 'inbox-glance-news'])('leaves a modifier click on a link of the glance to the browser (%s)', async (link) => {
    render(<InboxBell />)
    await userEvent.click(screen.getByTestId('inbox-bell'))
    const target = await screen.findByTestId(link)
    expect(fireEvent.click(target, { ctrlKey: true })).toBe(true)
    expect(router.push).not.toHaveBeenCalled()
    expect(fireEvent.click(target)).toBe(false)
    expect(router.push).toHaveBeenCalledExactlyOnceWith(target.getAttribute('href'))
  })

  test('picking an entry in the glance opens the page on that entry', async () => {
    render(<InboxBell />)
    await userEvent.click(screen.getByTestId('inbox-bell'))
    await userEvent.click((await screen.findAllByTestId('inbox-entry'))[0]!)
    expect(router.push).toHaveBeenCalledWith('/app/inbox?item=f')
  })

  test('on the inbox page it is where the reader is, and a click leads back', async () => {
    page.pathname = '/app/inbox'
    window.history.pushState({}, '', '/app/inbox')
    render(<InboxBell />)
    const bell = screen.getByTestId('inbox-bell')
    expect(bell).toHaveAttribute('aria-current', 'page')
    expect(bell).toHaveAccessibleName('Leave the inbox')
    await userEvent.click(bell)
    expect(router.back).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('inbox-glance')).not.toBeInTheDocument()
  })

  test('opened directly, with no history, the inbox is left for /app, which lands on a new personal chat, not back here', async () => {
    page.pathname = '/app/inbox'
    const length = vi.spyOn(window.history, 'length', 'get').mockReturnValue(1)
    render(<InboxBell />)
    await userEvent.click(screen.getByTestId('inbox-bell'))
    expect(router.back).not.toHaveBeenCalled()
    expect(router.push).toHaveBeenCalledWith('/app')
    expect(landingPath(encodeURIComponent('/app/inbox'))).toBe(FIRST_PLACE)
    expect(FIRST_PLACE).not.toBe('/app/inbox')
    length.mockRestore()
  })

  test('leaves a modifier click to the browser, which opens the page in a new tab', () => {
    render(<InboxBell />)
    const notPrevented = fireEvent.click(screen.getByTestId('inbox-bell'), { metaKey: true })
    expect(notPrevented).toBe(true)
    expect(screen.queryByTestId('inbox-glance')).not.toBeInTheDocument()
  })
})
