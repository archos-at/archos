import { render, screen } from '@/test-utils'
import { beforeEach, expect, test, vi } from 'vitest'
import { RailChatsSource, type RailChats } from '@/components/shell/rail-chats'
import { PhoneMenuMark } from './phone-menu-mark'

const inbox = vi.hoisted(() => ({ pending: 0, unread: 0 }))
vi.mock('@/features/collaboration/hooks/use-inbox', () => ({ useInboxBadge: () => inbox }))
vi.mock('@/features/product-feedback/components', () => ({ useFeedbackUpdatedCount: () => 0 }))
vi.mock('@/hooks/use-is-mobile', () => ({ useIsMobile: () => true }))

const show = (over: Partial<RailChats> = {}) =>
  render(
    <RailChatsSource value={{ items: [], allHref: '/app/personal/chat', ...over }}>
      <PhoneMenuMark canAccessInbox />
    </RailChatsSource>
  )
const waiting = (id: string, current = false) => ({ id, title: id, href: `/app/personal/chat?session=${id}`, current, activity: 'waiting' as const })

beforeEach(() => void Object.assign(inbox, { pending: 0, unread: 0 }))

test('the phone’s menu says how many chats wait, on both sides together, before any other news', () => {
  inbox.unread = 3
  show({ items: [waiting('a'), waiting('open', true)], callingOnOtherSide: 2 })
  expect(screen.getByRole('status', { name: '3 chats are waiting for you' })).toHaveClass('bg-your-turn')
})

test('without a waiting chat it stays the mark for news, and is gone without any', () => {
  inbox.unread = 1
  const { unmount } = show({ items: [waiting('open', true)] })
  expect(screen.getByRole('status', { name: 'News in the menu' })).toHaveClass('bg-primary')
  unmount()
  inbox.unread = 0
  show()
  expect(screen.queryByRole('status')).toBeNull()
})
