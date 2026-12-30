import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { describe, test, expect, vi } from 'vitest'
import { UserMessage } from './UserMessage'

describe('UserMessage', () => {
  describe('with an author (shared thread)', () => {
    test("renders a colleague's name and avatar, without the role tab", () => {
      render(
        <UserMessage
          content="Der Innenhof ist verschlossen."
          author={{ userId: 'user_anna', name: 'Anna Berger' }}
        />
      )

      expect(screen.getByText('Anna Berger')).toBeInTheDocument()
      expect(screen.getByTestId('message-author-initials')).toHaveTextContent('AB')
      expect(screen.queryByText(/^input$/i)).not.toBeInTheDocument()
    })

    test('text that merely looks like a mention stays plain text (spec MN-3)', () => {
      render(
        <UserMessage
          content="@Anna Berger kannst du den Plan prüfen?"
          author={{ userId: 'user_me', name: 'Me', isYou: true }}
        />
      )

      expect(screen.queryByTestId('mention-chip')).not.toBeInTheDocument()
    })
  })

  test('offers to ask again only where the thread says so', async () => {
    const onAskAgain = vi.fn()
    const { rerender } = render(<UserMessage content="Wie breit?" onAskAgain={onAskAgain} />)
    await userEvent.click(screen.getByRole('button', { name: 'Edit and ask again' }))
    expect(onAskAgain).toHaveBeenCalledOnce()
    rerender(<UserMessage content="Wie breit?" />)
    expect(screen.queryByRole('button', { name: 'Edit and ask again' })).not.toBeInTheDocument()
  })

  test('a message nobody typed says it was sent automatically, and names no person', () => {
    render(<UserMessage content="Was ist neu?" timestamp="2026-12-21T07:00:00.000Z" sentAutomatically />)
    expect(screen.getByText(/^Sent automatically · /)).toBeInTheDocument()
    expect(screen.queryByTestId('message-author-initials')).not.toBeInTheDocument()
  })
})
