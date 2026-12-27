import { render, screen } from '@/test-utils'
import { describe, expect, test } from 'vitest'
import { SidebarProvider } from '@/components/ui/sidebar'
import type { RailChat } from './rail-chats'
import { RailChatsStrip } from './rail-chats-strip'

const row = (id: string, over: Partial<RailChat> = {}): RailChat => ({ id, title: `Chat ${id}`, href: `/app/personal/chat?session=${id}`, current: false, ...over })
const show = (items: RailChat[]) =>
  render(
    <SidebarProvider>
      <RailChatsStrip chats={{ items, allHref: '/app/personal/chat' }} pillId="pill" />
    </SidebarProvider>
  )

describe('the folded rail', () => {
  test('one tile leads to the first chat that needs the person, and names it', () => {
    show([row('a', { activity: 'answered' }), row('b', { activity: 'waiting' })])
    expect(screen.getByRole('link', { name: /Chat b .*waiting for your answer/ })).toHaveAttribute('href', '/app/personal/chat?session=b')
  })

  test('says how many when several do', () => {
    show([row('a', { activity: 'failed' }), row('b', { activity: 'waiting' })])
    expect(screen.getByRole('link', { name: '2 chats are waiting for you' })).toBeInTheDocument()
  })

  test('has no tile while nothing waits, nor for the chat that is open', () => {
    show([row('a', { activity: 'answered' }), row('b', { activity: 'waiting', current: true })])
    expect(screen.queryByTestId('rail-chats-strip')).toBeNull()
  })
})
