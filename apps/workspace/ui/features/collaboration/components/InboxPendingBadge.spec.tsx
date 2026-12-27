import { describe, expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'

vi.mock('../hooks/use-inbox', () => ({ useInboxBadge: vi.fn() }))

import { useInboxBadge } from '../hooks/use-inbox'
import { InboxPendingBadge } from './InboxPendingBadge'

const news = () => screen.queryAllByLabelText(/^\d+ unread updates?$/)

describe('the inbox row says who waits with a number and news with a dot', () => {
  test.each([
    [{ pending: 0, unread: 2 }, false, false, true],
    [{ pending: 6, unread: 1 }, false, true, true],
    [{ pending: 6, unread: 1 }, true, true, false],
    [{ pending: 0, unread: 1 }, true, false, true],
    [{ pending: 0, unread: 0 }, false, false, false],
  ])('%o, on the folded rail’s corner: %s', (counts, corner, number, dot) => {
    vi.mocked(useInboxBadge).mockReturnValue(counts)
    render(<InboxPendingBadge corner={corner} />)
    expect(screen.queryByTestId('inbox-badge') !== null).toBe(number)
    expect(news()).toHaveLength(dot ? 1 : 0)
  })
})
