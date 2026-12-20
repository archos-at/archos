import { render, screen } from '@/test-utils'
import { describe, test, expect } from 'vitest'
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
})
