/**
 * @vitest-environment node
 */
import { describe, test, expect } from 'vitest'
import { sanitizeFilename } from './sanitize-filename'

describe('sanitizeFilename', () => {
  test('strips invalid filename characters', () => {
    expect(sanitizeFilename('Report: Q1/Q2 <2026>')).toBe('report-q1q2-2026')
  })

  test('handles backslashes', () => {
    expect(sanitizeFilename('path\\to\\report')).toBe('pathtoreport')
  })
})
