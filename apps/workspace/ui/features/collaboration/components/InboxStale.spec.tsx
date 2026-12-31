import { afterEach, expect, test, vi } from 'vitest'
import { toast } from 'sonner'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor } from '@/test-utils'
import type { InboxItemView } from '@/lib/inbox/types'
import type { InboxMatter } from '../lib/inbox-matters'
import { InboxStale } from './InboxStale'

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }))
afterEach(() => void vi.clearAllMocks())

const item = (id: string): InboxItemView =>
  ({ id, type: 'agent.proposal_waiting', actionable: true, state: 'unread', anchorId: `p-${id}`, href: '/app', subject: `Chat ${id}`, excerpt: null, mentions: [], variant: null, count: 1, dueOn: null, createdAt: '2026-10-21T08:00:00Z', updatedAt: '2026-10-21T08:00:00Z' }) as unknown as InboxItemView
const matters: InboxMatter[] = [{ key: 'm1', requests: [item('a'), item('b')], news: [] }, { key: 'm2', requests: [item('c')], news: [] }]

test('folded, it says only how many there are, and nothing can be declined unseen', () => {
  render(<InboxStale matters={matters} open={false} onOpenChange={vi.fn()} openId={null} onPick={vi.fn()} onDismissed={vi.fn()} />)
  expect(screen.getByRole('heading')).toHaveTextContent('2')
  expect(screen.queryByTestId('inbox-stale-dismiss')).toBeNull()
})

test('one confirmed no declines every proposal, and those that failed stay', async () => {
  const dismiss = vi.fn((id: string) => (id === 'p-c' ? Promise.reject(new Error('busy')) : Promise.resolve()))
  const onDismissed = vi.fn()
  render(<InboxStale matters={matters} open onOpenChange={vi.fn()} openId={null} onPick={vi.fn()} onDismissed={onDismissed} dismiss={dismiss} />)
  await userEvent.click(screen.getByTestId('inbox-stale-dismiss'))
  expect(dismiss).not.toHaveBeenCalled()
  await userEvent.click(screen.getByTestId('inbox-stale-confirm'))
  await waitFor(() => expect(onDismissed).toHaveBeenCalled())
  expect(dismiss.mock.calls.map(([id]) => id)).toEqual(['p-a', 'p-b', 'p-c'])
  expect(onDismissed.mock.calls[0]![0].map((one: InboxItemView) => one.id)).toEqual(['a', 'b'])
  expect(toast.error).toHaveBeenCalled()
})
