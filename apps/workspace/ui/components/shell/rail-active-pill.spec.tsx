import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

const moved = vi.hoisted(() => vi.fn())
vi.mock('@/components/motion', () => ({
  springGlide: {},
  motion: { span: () => (moved(), null) },
}))

import { RailActivePill } from './rail-active-pill'

describe('RailActivePill', () => {
  it('is simply where its row is: nothing that could travel from the last one', () => {
    const { container } = render(<RailActivePill />)
    expect(container.querySelector('[data-slot="rail-active-pill"]')).not.toBeNull()
    expect(moved).not.toHaveBeenCalled()
  })
})
