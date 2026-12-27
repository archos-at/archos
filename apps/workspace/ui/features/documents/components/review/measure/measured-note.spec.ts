// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { measuredNote } from './measured-note'

const tape = { page: 2, points: [[0.1, 0.2], [0.3, 0.2]] as [number, number][], closed: false }
const size = { width: 1000, height: 800 }

describe('the annotation a finished measurement becomes', () => {
  it('carries the value as read, on the measured page', () => {
    expect(measuredNote({ ...tape, doubtful: false }, size, '3,004 m')).toMatchObject({ page: 2, shape: 'point', body: '3,004 m' })
  })

  it('keeps ≈ before a doubtful reading, from the chip and the right-click alike', () => {
    expect(measuredNote({ ...tape, doubtful: true }, size, '3,004 m').body).toBe('≈ 3,004 m')
  })
})
