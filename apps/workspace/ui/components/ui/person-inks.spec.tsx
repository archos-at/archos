import { afterEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { forgetInksForTests, knownInk } from '@/lib/person-inks/known'
import { avatarHue } from './avatar-identity'
import { PersonAvatar } from './avatar-stack'
import { PersonInks } from './person-inks'

afterEach(() => forgetInksForTests())

describe('PersonInks', () => {
  it('puts the office’s inks in the page itself, so the first paint already draws each person in their ink', () => {
    const { container } = render(<PersonInks inks={{ user_anna: 1, user_bert: 4 }} />)

    expect(container.querySelector('style[data-person-inks]')?.textContent).toContain('--ink-of-user_5f_bert:var(--person-ink-4)')
    expect(knownInk('user_anna')).toBe(1)
    expect(avatarHue('user_bert')).toBe(345)
  })
})

describe('PersonAvatar', () => {
  it('learns the ink the response that named the person carried', () => {
    render(<PersonAvatar person={{ userId: 'user_zoe', name: 'Zoe Vogel', ink: 6 }} />)

    expect(screen.getByTestId('person-avatar')).toHaveTextContent('ZV')
    expect(knownInk('user_zoe')).toBe(6)
  })

  it('draws a person whose ink has not arrived in the neutral tint, never a guessed hue', () => {
    render(<PersonAvatar person={{ userId: 'user_new', name: 'New Person' }} />)

    expect(knownInk('user_new')).toBeNull()
    expect(avatarHue('user_new')).toBeNull()
  })
})
