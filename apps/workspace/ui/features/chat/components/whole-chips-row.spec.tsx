import { afterEach, describe, expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { WholeChipsRow } from './whole-chips-row'

const CHIP_HEIGHT = 24

function layOut(rowOf: Record<string, number>): void {
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(CHIP_HEIGHT)
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
    return (rowOf[this.textContent ?? ''] ?? 0) * (CHIP_HEIGHT + 6)
  })
}

const chips = ['Guideline', 'Building code', 'Fire concept'].map((name) => (
  <span role="listitem" key={name}>
    <button type="button">{name}</button>
  </span>
))

afterEach(() => vi.restoreAllMocks())

describe('WholeChipsRow', () => {
  test('a chip that does not fit whole is counted as folded and cannot be reached by keyboard', () => {
    layOut({ 'Fire concept': 1 })
    const onFoldedChange = vi.fn()
    render(<WholeChipsRow label="Sources" onFoldedChange={onFoldedChange}>{chips}</WholeChipsRow>)

    expect(onFoldedChange).toHaveBeenLastCalledWith(1)
    const folded = screen.getByText('Fire concept').closest('[role="listitem"]')
    expect(folded).toHaveAttribute('inert')
    expect(screen.getByText('Building code').closest('[role="listitem"]')).not.toHaveAttribute('inert')
  })

  test('with room for every chip nothing is folded', () => {
    layOut({})
    const onFoldedChange = vi.fn()
    render(<WholeChipsRow label="Sources" onFoldedChange={onFoldedChange}>{chips}</WholeChipsRow>)

    expect(onFoldedChange).toHaveBeenLastCalledWith(0)
  })
})
