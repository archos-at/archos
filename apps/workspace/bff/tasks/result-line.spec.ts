import { describe, expect, it } from 'vitest'
import { resultLineOf } from './result-line'

describe('the line that announces a report', () => {
  it('is its first sentence, without the heading and the markup', () => {
    expect(resultLineOf('# Wochenbericht\n\n**Zwei** Pläne sind neu.\n\nMehr dazu')).toBe('Zwei Pläne sind neu.')
  })

  it('is nothing where the report says nothing', () => {
    expect(resultLineOf(null)).toBeNull()
    expect(resultLineOf('# Wochenbericht\n')).toBeNull()
  })

  it('keeps to one bounded line', () => {
    expect(resultLineOf('x'.repeat(400))).toHaveLength(200)
  })
})
