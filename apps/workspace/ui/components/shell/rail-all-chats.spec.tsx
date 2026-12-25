import type { AnchorHTMLAttributes, JSX } from 'react'
import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { RailChatList } from './rail-chats'

const navigated = vi.hoisted(() => vi.fn())

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; onNavigate?: (event: { preventDefault: () => void }) => void }

vi.mock('next/link', () => ({
  default: function Link({ href, onClick, onNavigate, ...props }: LinkProps): JSX.Element {
    const follow = (): void => {
      let kept = false
      onNavigate?.({ preventDefault: () => (kept = true) })
      if (!kept) navigated(href)
    }
    return (
      <a
        {...props}
        href={href}
        onClick={(event) => {
          event.preventDefault()
          onClick?.(event)
          follow()
        }}
      />
    )
  },
}))

const ALL = '/app/projects/p1/chat'

beforeEach(() => navigated.mockReset())

test.each([
  ['opens the list without a second entry for the chat it is on', true, []],
  ['goes to the chat first from another page', false, [[ALL]]],
])('all chats %s', async (_name, onAllHref, went) => {
  const onOpenAll = vi.fn()
  render(<RailChatList chats={{ items: [{ id: 'c1', title: 'Garage', href: `${ALL}?session=c1`, current: true }], allHref: ALL, more: true, onAllHref, onOpenAll }} />)
  await userEvent.setup().click(screen.getByTestId('rail-all-chats'))
  expect(onOpenAll).toHaveBeenCalledOnce()
  expect(navigated.mock.calls).toEqual(went)
})
