/**
 * @vitest-environment node
 */
import { describe, test, expect } from 'vitest'
import {
  formatByteProgress,
  formatBytes,
  formatCredits,
  formatMomentNamingToday,
  formatDayRange,
  formatMetres,
  formatUsd,
  officeDay,
} from './format'

describe('formatMomentNamingToday', () => {
  test('names today, so a time alone never reads as a version of some other day', () => {
    const now = new Date()
    now.setHours(13, 39, 0, 0)
    expect(formatMomentNamingToday(now.toISOString(), 'de')).toBe('heute, 13:39')
    expect(formatMomentNamingToday(now.toISOString(), 'en')).toMatch(/^today, /)
    const before = new Date(now.getFullYear() - 1, 2, 9, 8, 5)
    expect(formatMomentNamingToday(before.toISOString(), 'de')).toBe(`09.03.${now.getFullYear() - 1}, 08:05`)
  })
})

describe('officeDay', () => {
  test('turns at midnight on the office’s wall, not at midnight UTC', () => {
    expect(officeDay(new Date('2026-12-22T22:59:00Z'))).toBe('2026-12-22')
    expect(officeDay(new Date('2026-12-22T23:39:00Z'))).toBe('2026-12-23')
    expect(officeDay(new Date('2026-07-14T22:01:00Z'))).toBe('2026-07-15')
  })
})

describe('formatUsd', () => {
  test('shows a sub-cent cost as "< $0.01", not as free', () => {
    expect(formatUsd(0.004, 'en')).toBe('< $0.01')
    expect(formatUsd(0.004, 'de')).toBe('< 0,01\u00a0$')
    expect(formatUsd(0.01, 'en')).toBe('$0.01')
  })

  test('a wider unit for rates moves the floor with it', () => {
    expect(formatUsd(0.0001, 'en', { maximumFractionDigits: 4 })).toBe('$0.0001')
    expect(formatUsd(0.1, 'en', { maximumFractionDigits: 4 })).toBe('$0.10')
    expect(formatUsd(0.00001, 'en', { maximumFractionDigits: 4 })).toBe('< $0.0001')
  })
})

describe('formatMetres', () => {
  test('a length with its unit, two decimals at least and a millimetre at most', () => {
    expect(formatMetres(4.25, 'de')).toMatch(/^4,25\sm$/)
    expect(formatMetres(4.25, 'en')).toMatch(/^4\.25\sm$/)
    expect(formatMetres(12, 'de')).toMatch(/^12,00\sm$/)
    expect(formatMetres(0.1254, 'en')).toMatch(/^0\.125\sm$/)
  })
})

describe('formatDayRange', () => {
  test('an inclusive range of UTC days in the locale range form', () => {
    expect(formatDayRange('2026-09-01', '2026-09-30', 'de')).toBe('1.–30. Sept. 2026')
    expect(formatDayRange('2026-09-01', '2026-09-30', 'en')).toMatch(/^Sep 1\s–\s30, 2026$/)
    expect(formatDayRange('2026-12-15', '2027-01-10', 'de')).toMatch(/^15\. Dez\. 2026\s–\s10\. Jan\. 2027$/)
    expect(formatDayRange('2026-11-23', '2026-11-29', 'en-GB', 'long')).toMatch(/^23\s–\s29 November 2026$/)
  })
})

describe('formatCredits', () => {
  test('whole numbers with locale grouping once the value is worth counting', () => {
    expect(formatCredits(1234.6, 'en-US')).toBe('1,235')
    expect(formatCredits(1234.6, 'de')).toBe('1.235')
  })

  test('one decimal below ten, so a cheap call is not shown as nothing', () => {
    expect(formatCredits(0.44, 'en-US')).toBe('0.4')
    expect(formatCredits(9.96, 'en-US')).toBe('10')
  })
})

describe('formatBytes', () => {
  test('counts in decimal units, matching the numbers configured beside it', () => {
    expect(formatBytes(1_000_000_000, 'en-US')).toBe('1 GB')
    expect(formatBytes(100_000_000, 'en-US')).toBe('100 MB')
  })

  test('absorbs the nullable sizes the document rows carry', () => {
    expect(formatBytes(null)).toBe('0 B')
    expect(formatBytes(undefined)).toBe('0 B')
    expect(formatBytes(0)).toBe('0 B')
  })
})

describe('formatByteProgress', () => {
  test('says a transfer as two sizes in the total’s unit, each with one decimal from MB up', () => {
    expect(formatByteProgress(3_000_000, 6_000_000, 'de')).toEqual({ done: '3,0', total: '6,0 MB' })
    expect(formatByteProgress(450_000, 6_000_000, 'en')).toEqual({ done: '0.5', total: '6.0 MB' })
    expect(formatByteProgress(120_000, 361_000, 'de')).toEqual({ done: '120', total: '361 kB' })
  })
})
