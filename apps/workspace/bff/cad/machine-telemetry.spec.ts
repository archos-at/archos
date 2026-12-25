import { describe, expect, it } from 'vitest'
import { stricterTelemetry } from './machine-telemetry'

describe('how much a computer reports when its IT and its office both chose', () => {
  it.each([
    ['on', 'on', 'on'],
    ['on', 'errors', 'errors'],
    ['errors', 'on', 'errors'],
    ['on', 'off', 'off'],
    ['off', 'on', 'off'],
    ['errors', 'off', 'off'],
  ] as const)('IT %s and office %s report %s', (it_, office, kept) => {
    expect(stricterTelemetry(it_, office)).toBe(kept)
  })
})
