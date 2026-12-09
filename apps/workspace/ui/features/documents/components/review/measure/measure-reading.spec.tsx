import { describe, expect, it } from 'vitest'
import { render, screen } from '@/test-utils'
import { MeasureReadingLines, type ShownReading } from './measure-reading'

const READING: ShownReading = {
  value: 3,
  unit: 'm',
  low: 2.98,
  high: 3.02,
  provenance: 'vector_verified',
  scaleRatio: 100,
}

describe('a reading checked against the sheet', () => {
  it('gives the perimeter to the centimetre, as an architect writes it', () => {
    render(<MeasureReadingLines reading={{ ...READING, unit: 'm2', value: 31.4, low: 31.2, high: 31.6, perimeter: 22.578 }} />)
    expect(screen.getByTestId('measure-reading-perimeter')).toHaveTextContent('Perimeter 22.58 m')
  })
})

describe('a room found by one click', () => {
  it('says what the reading had to assume, with the area had it gone the other way', () => {
    render(
      <MeasureReadingLines
        reading={{ ...READING, unit: 'm2', value: 47.2, low: 47.1, high: 47.3, judgements: [{ kind: 'piers', count: 1, otherwise: 47.59, widestM: null }] }}
      />,
    )
    expect(screen.getByTestId('sheet-room-judgement')).toHaveTextContent(/^Leaves out 1 pier · 47\.6 m² with it$/)
  })
})
