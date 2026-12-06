import { describe, expect, it } from 'vitest'
import { render, screen } from '@/test-utils'
import { MeasureDraftBody, MeasureReadingLines, type ShownReading } from './measure-reading'

const READING: ShownReading = {
  value: 3,
  unit: 'm',
  low: 2.98,
  high: 3.02,
  provenance: 'vector_verified',
  scaleRatio: 100,
}

describe('a reading checked against the sheet', () => {
  it('says when the printed figure on the span agrees, and warns when it differs', () => {
    const { rerender } = render(<MeasureReadingLines reading={{ ...READING, printedCheck: { text: '3,00', agrees: true } }} />)
    expect(screen.getByTestId('measure-reading-printed')).toHaveTextContent('3,00')
    expect(screen.getByTestId('measure-reading-printed')).toHaveAttribute('data-agrees', 'true')

    rerender(<MeasureReadingLines reading={{ ...READING, printedCheck: { text: '3,20', agrees: false } }} />)
    expect(screen.getByTestId('measure-reading-printed')).toHaveAttribute('data-agrees', 'false')
  })

  it('shows the perimeter of an area and nothing for a distance', () => {
    const { rerender } = render(<MeasureReadingLines reading={{ ...READING, unit: 'm2', value: 12, low: 11.9, high: 12.1, perimeter: 14 }} />)
    expect(screen.getByTestId('measure-reading-perimeter')).toHaveTextContent('14')

    rerender(<MeasureReadingLines reading={READING} />)
    expect(screen.queryByTestId('measure-reading-perimeter')).toBeNull()
    expect(screen.queryByTestId('measure-reading-printed')).toBeNull()
  })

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

  it('heads the reading with the room stamp and offers it as the name on the sheet', () => {
    render(
      <MeasureDraftBody
        reading={{ ...READING, unit: 'm2', value: 31.4, low: 31.2, high: 31.6, room: ['1.01', 'Wohnen 1'] }}
        onKeep={async () => undefined}
        onDiscard={() => undefined}
      />
    )
    expect(screen.getByTestId('measure-reading-room')).toHaveTextContent('1.01 Wohnen 1')
    expect(screen.getByTestId('measure-note')).toHaveValue('1.01 Wohnen 1')
  })
})
