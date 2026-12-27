import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@/test-utils'

const shown = vi.hoisted(() => ({ pathname: '/app/personal/chat' }))
vi.mock('next/navigation', () => ({ usePathname: () => shown.pathname }))
vi.mock('@/lib/release-notes/client', () => ({ postReleaseSummarySeen: vi.fn().mockResolvedValue(true) }))
vi.mock('@/lib/analytics/posthog', () => ({ capturePosthog: vi.fn() }))

import { capturePosthog } from '@/lib/analytics/posthog'
import { postReleaseSummarySeen } from '@/lib/release-notes/client'
import type { WhatsNewNoticeState } from '@/lib/release-notes/release-notes-wire'
import { UnseenNewsProvider, useUnseenNews } from './unseen-news'

const STATE: WhatsNewNoticeState = {
  summary: {
    id: '2026-W44',
    date: '2026-10-26',
    dateEnd: '2026-11-01',
    summary: { en: 'Ctrl+K now searches everything your office holds.', de: 'Strg+K durchsucht jetzt alles.' },
  },
  quietly: false,
}

const Mark = () => <output>{useUnseenNews() ? 'unseen' : 'seen'}</output>
const page = (state: WhatsNewNoticeState | null) => (
  <UnseenNewsProvider state={state}>
    <Mark />
  </UnseenNewsProvider>
)

describe('unseen news', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    shown.pathname = '/app/personal/chat'
  })

  it('interrupts nobody: a new week only marks its place, and stays owed', () => {
    render(page(STATE))
    expect(screen.getByRole('status')).toHaveTextContent('unseen')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(postReleaseSummarySeen).not.toHaveBeenCalled()
  })

  it('is settled by opening the page, and stays settled after leaving it', async () => {
    const { rerender } = render(page(STATE))
    shown.pathname = '/app/whats-new'
    rerender(page(STATE))
    await waitFor(() => expect(postReleaseSummarySeen).toHaveBeenCalledWith('2026-W44'))
    expect(capturePosthog).toHaveBeenCalledWith('whats_new_opened', { week: '2026-W44' })
    shown.pathname = '/app/personal/chat'
    rerender(page(STATE))
    expect(screen.getByRole('status')).toHaveTextContent(/^seen$/)
    expect(postReleaseSummarySeen).toHaveBeenCalledTimes(1)
  })

  it('owes someone new here nothing: the week is recorded without a mark', async () => {
    render(page({ ...STATE, quietly: true }))
    await waitFor(() => expect(postReleaseSummarySeen).toHaveBeenCalledWith('2026-W44'))
    expect(screen.getByRole('status')).toHaveTextContent(/^seen$/)
    expect(capturePosthog).not.toHaveBeenCalled()
  })

  it('has nothing to mark when the server owes nothing (seen, turned off, or no summary)', () => {
    render(page(null))
    expect(screen.getByRole('status')).toHaveTextContent(/^seen$/)
    expect(postReleaseSummarySeen).not.toHaveBeenCalled()
  })
})
