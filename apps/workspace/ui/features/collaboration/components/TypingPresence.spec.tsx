import { describe, expect, it } from 'vitest'
import { render, screen } from '@/test-utils'
import type { DirectoryPerson } from '@/lib/sharing/types'
import { TypingPresence } from './TypingPresence'

const person = (userId: string, name: string): DirectoryPerson =>
  ({ userId, name, email: `${userId}@example.test`, profilePictureUrl: null }) as DirectoryPerson

describe('TypingPresence', () => {
  it('joins exactly two names with a conjunction, not a comma', () => {
    render(
      <TypingPresence typists={[person('u1', 'Anna Berger'), person('u2', 'Tobias Kern')]} />
    )
    expect(screen.getByRole('status')).toHaveTextContent(
      'Anna Berger and Tobias Kern are writing…',
    )
  })

  it('keeps the comma when a count follows the names', () => {
    render(
      <TypingPresence
        typists={[
          person('u1', 'Anna Berger'),
          person('u2', 'Tobias Kern'),
          person('u3', 'Lena Fuchs'),
        ]}
      />
    )
    expect(screen.getByRole('status')).toHaveTextContent(
      'Anna Berger, Tobias Kern and 1 other are writing…',
    )
  })

  it('counts whom the member list does not name beside those it does, and calls them somebody when alone', () => {
    const unnamed = (userId: string) => ({ userId, name: null, profilePictureUrl: null })
    const { rerender } = render(<TypingPresence typists={[unnamed('u9'), person('u1', 'Anna Berger')]} />)
    expect(screen.getByRole('status')).toHaveTextContent('Anna Berger and 1 other are writing…')
    rerender(<TypingPresence typists={[unnamed('u9')]} />)
    expect(screen.getByRole('status')).toHaveTextContent('Someone is writing…')
  })

  it('announces the line exactly once', () => {
    render(<TypingPresence typists={[person('u1', 'Anna Berger')]} />)
    const visible = screen.getByText('Anna Berger is writing…', { selector: 'span[aria-hidden]' })
    expect(visible).toBeInTheDocument()
  })

  it('counts the rest instead of listing them', () => {
    render(
      <TypingPresence
        typists={[
          person('u1', 'Anna Berger'),
          person('u2', 'Tobias Kern'),
          person('u3', 'Lena Fuchs'),
          person('u4', 'Marek Novák'),
        ]}
      />
    )
    const line = screen.getByTestId('typing-presence')
    expect(line).toHaveTextContent('2')
    expect(line).not.toHaveTextContent('Lena Fuchs')
  })
})
