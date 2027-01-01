import { describe, expect, test } from 'vitest'
import { render, screen } from '@/test-utils'
import drawing from './house-drawing.generated.json'
import { HOUSE_STAGES, HouseDrawing } from './house-drawing'

const drawnParts = () => screen.getByTestId('house-drawing').querySelectorAll('.is-drawn').length

describe('HouseDrawing', () => {
  test('each stage draws more of it, and the last one all of it', () => {
    const { rerender } = render(<HouseDrawing stage="plot" />)
    const counts = HOUSE_STAGES.map((stage) => {
      rerender(<HouseDrawing stage={stage} />)
      return drawnParts()
    })
    expect(counts).toEqual([...new Set(counts)].sort((a, b) => a - b))
    expect(counts.at(-1)).toBe(drawing.parts.length + 1)
  })
})
