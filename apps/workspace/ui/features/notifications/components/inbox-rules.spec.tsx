import { beforeEach, expect, test, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test-utils'

const page = vi.hoisted(() => ({ search: '' }))
const router = vi.hoisted(() => ({ replace: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/app/inbox', useSearchParams: () => new URLSearchParams(page.search) }))
vi.mock('../hooks/use-push-notifications', () => ({ usePushNotifications: vi.fn() }))

import { Dialog } from '@/components/ui/dialog'
import { PUSH_CATEGORIES } from '@/lib/inbox/push-categories'
import { usePushNotifications } from '../hooks/use-push-notifications'
import { pushFixture } from './fixtures'
import { InboxRules, InboxRulesView } from './inbox-rules'

beforeEach(() => {
  vi.clearAllMocks()
  page.search = ''
  vi.mocked(usePushNotifications).mockReturnValue(pushFixture())
})

test('opens in the address and closes out of it, and what else stands there stays', async () => {
  page.search = 'tab=news'
  const view = render(<InboxRules />)
  await userEvent.click(screen.getByTestId('inbox-rules-open'))
  expect(router.replace).toHaveBeenLastCalledWith('/app/inbox?tab=news&rules=all', { scroll: false })
  expect(usePushNotifications).not.toHaveBeenCalled()

  page.search = 'tab=news&rules=activity'
  view.rerender(<InboxRules />)
  expect(screen.getByTestId('inbox-rules')).toBeInTheDocument()
  await userEvent.keyboard('{Escape}')
  expect(router.replace).toHaveBeenLastCalledWith('/app/inbox?tab=news', { scroll: false })
})

test('says where things go, and offers this device only while it is off', () => {
  const view = render(<Dialog open><InboxRulesView push={pushFixture()} /></Dialog>)
  for (const place of ['To do', 'Updates', 'Later', 'Done']) expect(screen.getByText(place)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Turn on' })).toBeInTheDocument()
  view.rerender(<Dialog open><InboxRulesView push={pushFixture({ thisDeviceOn: true })} /></Dialog>)
  expect(screen.queryByRole('button', { name: 'Turn on' })).not.toBeInTheDocument()
})

test('keeps a row’s room for every kind while the rules are read', () => {
  render(<Dialog open><InboxRulesView push={pushFixture({ phase: 'loading' })} /></Dialog>)
  const rows = screen.getAllByTestId('inbox-rule-skeleton')
  expect(rows).toHaveLength(PUSH_CATEGORIES.length)
  for (const row of rows) expect(row.querySelector('p')).not.toBeEmptyDOMElement()
  expect(screen.queryByTestId('inbox-rule-activity')).not.toBeInTheDocument()
})
