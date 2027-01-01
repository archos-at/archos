import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { fireEvent, render, screen, within } from '@/test-utils'
import type { InboxItemView } from '@/lib/inbox/types'

vi.mock('../hooks/use-inbox', () => ({ useInboxList: vi.fn() }))

const router = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/app/projects/p1/chat',
}))

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

import { useInboxList, type UseInboxListResult } from '../hooks/use-inbox'
import Link from 'next/link'
import { InboxGlance } from './InboxGlance'

const Row = ({ here = false }: { here?: boolean }) => (
  <InboxGlance here={here}>
    {({ ref, open, onClick }) => (
      <li ref={ref}>
        <Link href="/app/inbox" data-testid="inbox-row" data-state={open ? 'open' : 'closed'} onClick={onClick}>
          Inbox
        </Link>
      </li>
    )}
  </InboxGlance>
)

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
  vi.mocked(useInboxList).mockReturnValue(hook(waiting, { counts: { requests: 6, news: 9, unread: 3, later: 0 } }))
})
afterEach(() => vi.clearAllMocks())

describe('InboxGlance', () => {
  test('a plain click opens a glance: who waits, their four oldest requests, the news count and the way to the page', async () => {
    render(<Row />)
    await userEvent.click(screen.getByTestId('inbox-row'))
    const glance = await screen.findByTestId('inbox-glance')
    expect(useInboxList).toHaveBeenCalledWith(true, 'requests')
    expect(screen.getByTestId('inbox-glance-head')).toHaveTextContent('Anna Weber is waiting for you')
    expect(within(glance).getAllByTestId('inbox-entry').map((entry) => entry.getAttribute('data-item-id'))).toEqual(['f', 'e', 'd', 'c'])
    expect(screen.getByTestId('inbox-glance-news')).toHaveTextContent('3 unread updates')
    expect(within(glance).getByRole('link', { name: 'Open inbox' })).toHaveAttribute('href', '/app/inbox')
    expect(router.push).not.toHaveBeenCalled()
  })

  test('claims neither a list nor an empty inbox while it is still reading', async () => {
    vi.mocked(useInboxList).mockReturnValue(hook([], { loading: true }))
    render(<Row />)
    await userEvent.click(screen.getByTestId('inbox-row'))
    const glance = await screen.findByTestId('inbox-glance')
    expect(within(glance).queryByRole('list')).toBeNull()
    expect(glance).not.toHaveTextContent('Nobody is waiting for you')
    expect(screen.getByTestId('inbox-glance-head')).toHaveTextContent('Inbox')
  })

  test('says nothing of news once all of it was read', async () => {
    vi.mocked(useInboxList).mockReturnValue(hook(waiting, { counts: { requests: 6, news: 9, unread: 0, later: 0 } }))
    render(<Row />)
    await userEvent.click(screen.getByTestId('inbox-row'))
    await screen.findByTestId('inbox-glance')
    expect(screen.queryByTestId('inbox-glance-news')).toBeNull()
  })

  test('does not call an inbox empty that could not be loaded, and reads it again on a press', async () => {
    const refresh = vi.fn()
    vi.mocked(useInboxList).mockReturnValue(hook([], { error: true, refresh }))
    render(<Row />)
    await userEvent.click(screen.getByTestId('inbox-row'))
    const glance = await screen.findByTestId('inbox-glance')
    expect(glance).toHaveTextContent('Your inbox could not be loaded.')
    expect(glance).not.toHaveTextContent('Nobody is waiting for you')
    await userEvent.click(within(glance).getByTestId('load-error-retry'))
    expect(refresh).toHaveBeenCalledOnce()
  })

  test.each(['inbox-glance-open', 'inbox-glance-news'])('leaves a modifier click on a link of the glance to the browser (%s)', async (link) => {
    render(<Row />)
    await userEvent.click(screen.getByTestId('inbox-row'))
    const target = await screen.findByTestId(link)
    expect(fireEvent.click(target, { ctrlKey: true })).toBe(true)
    expect(router.push).not.toHaveBeenCalled()
    expect(fireEvent.click(target)).toBe(false)
    expect(router.push).toHaveBeenCalledExactlyOnceWith(target.getAttribute('href'))
  })

  test('picking an entry in the glance opens the page on that entry', async () => {
    render(<Row />)
    await userEvent.click(screen.getByTestId('inbox-row'))
    await userEvent.click((await screen.findAllByTestId('inbox-entry'))[0]!)
    expect(router.push).toHaveBeenCalledWith('/app/inbox?item=f')
  })

  test('a second press on the row folds the glance away', async () => {
    render(<Row />)
    await userEvent.click(screen.getByTestId('inbox-row'))
    await screen.findByTestId('inbox-glance')
    await userEvent.click(screen.getByTestId('inbox-row'))
    expect(screen.getByTestId('inbox-row')).toHaveAttribute('data-state', 'closed')
  })

  test('on the inbox’s own page the row is a plain link', () => {
    render(<Row here />)
    expect(fireEvent.click(screen.getByTestId('inbox-row'))).toBe(true)
    expect(screen.queryByTestId('inbox-glance')).not.toBeInTheDocument()
  })

  test('leaves a modifier click to the browser, which opens the page in a new tab', () => {
    render(<Row />)
    const notPrevented = fireEvent.click(screen.getByTestId('inbox-row'), { metaKey: true })
    expect(notPrevented).toBe(true)
    expect(screen.queryByTestId('inbox-glance')).not.toBeInTheDocument()
  })
})
