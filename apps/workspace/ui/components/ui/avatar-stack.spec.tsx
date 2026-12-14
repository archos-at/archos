import { describe, expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'

import { AvatarStack, type AvatarStackPerson } from './avatar-stack'

const person = (
  userId: string,
  name: string,
  profilePictureUrl: string | null = null,
): AvatarStackPerson => ({ userId, name, profilePictureUrl })

const PEOPLE = [
  person('u-matthias', 'Matthias Bigl'),
  person('u-anna', 'Anna Weber'),
  person('u-markus', 'Markus Hofer'),
  person('u-zoe', 'Zoe Vogel'),
]

describe('AvatarStack', () => {
  test('draws a disc per person, with their initials', () => {
    render(<AvatarStack people={PEOPLE} />)

    expect(screen.getAllByTestId('person-avatar')).toHaveLength(4)
    expect(screen.getByText('MB')).toBeInTheDocument()
    expect(screen.getByText('ZV')).toBeInTheDocument()
  })

  test('renders people in the order given — ordering is the caller’s information', () => {
    const reversed = [...PEOPLE].reverse()
    render(<AvatarStack people={reversed} />)

    const initials = screen
      .getAllByTestId('person-avatar')
      .map((disc) => disc.textContent?.trim())
    expect(initials).toEqual(['ZV', 'MH', 'AW', 'MB'])
  })

  test('collapses the tail into a +N bubble', () => {
    render(<AvatarStack people={[...PEOPLE, person('u-eva', 'Eva Ritter')]} max={3} />)

    expect(screen.getAllByTestId('person-avatar')).toHaveLength(3)
    expect(screen.getByTestId('avatar-stack-overflow')).toHaveTextContent('+2')
  })

  test('no bubble when everybody fits', () => {
    render(<AvatarStack people={PEOPLE} max={4} />)
    expect(screen.queryByTestId('avatar-stack-overflow')).not.toBeInTheDocument()
  })

  test('the same person twice keeps both faces (two outstanding requests)', () => {
    render(<AvatarStack people={[PEOPLE[1], PEOPLE[1]]} />)
    expect(screen.getAllByTestId('person-avatar')).toHaveLength(2)
  })
})
