import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { SelectionPill } from './selection-pill'

const PILL_WIDTH = 240

afterEach(() => vi.restoreAllMocks())

function centreFor(selectionCentre: number): number {
  vi.stubGlobal('innerWidth', 390)
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(PILL_WIDTH)
  render(
    <SelectionPill rect={new DOMRect(selectionCentre - 10, 300, 20, 16)} coarse pillRef={createRef()} testId="pill">
      <button type="button">Ask</button>
    </SelectionPill>,
  )
  return Number.parseFloat(screen.getByTestId('pill').style.left)
}

describe('SelectionPill', () => {
  it.each([
    ['the left edge', 27, 12 + PILL_WIDTH / 2],
    ['the middle', 195, 195],
    ['the right edge', 370, 390 - 12 - PILL_WIDTH / 2],
  ])('keeps the whole pill on the screen at %s', (_where, selection, centre) => {
    expect(centreFor(selection)).toBe(centre)
  })
})
