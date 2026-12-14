import { describe, expect, test } from 'vitest'
import { render, screen } from '@/test-utils'

import { InboxBadge } from './InboxBadge'

describe('InboxBadge', () => {
  test('a rise replays the arrival once, and a re-render inside it does not cut it off', () => {
    const pill = (): Element => screen.getByTestId('inbox-badge').parentElement!
    const { rerender } = render(<InboxBadge pending={2} />)
    const atRest = pill()
    rerender(<InboxBadge pending={3} />)
    const arriving = pill()
    expect(arriving).not.toBe(atRest)
    rerender(<InboxBadge pending={3} />)
    expect(pill()).toBe(arriving)
    rerender(<InboxBadge pending={1} />)
    expect(pill()).toBe(arriving)
  })
})
