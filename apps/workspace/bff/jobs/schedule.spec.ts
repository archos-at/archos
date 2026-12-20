/**
 * @vitest-environment node
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BadRequestError } from '@/lib/api/errors'
import {
  DEFAULT_MIN_INTERVAL_MINUTES,
  isFiveFieldCron,
  minIntervalMinutesFromEnv,
  validateCron,
} from './schedule'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('isFiveFieldCron', () => {
  it('accepts exactly 5 fields, rejects 6-field (seconds) and malformed', () => {
    expect(isFiveFieldCron('0 9 * * 1')).toBe(true)
    expect(isFiveFieldCron('*/5 * * * *')).toBe(true)
    expect(isFiveFieldCron('0 0 9 * * 1')).toBe(false) // 6-field
    expect(isFiveFieldCron('0 9 * *')).toBe(false) // 4-field
  })
})

describe('minIntervalMinutesFromEnv', () => {
  it('defaults to 15 and honours a positive override', () => {
    expect(minIntervalMinutesFromEnv()).toBe(DEFAULT_MIN_INTERVAL_MINUTES)
    vi.stubEnv('SKILL_MIN_INTERVAL_MINUTES', '30')
    expect(minIntervalMinutesFromEnv()).toBe(30)
    vi.stubEnv('SKILL_MIN_INTERVAL_MINUTES', 'abc')
    expect(minIntervalMinutesFromEnv()).toBe(DEFAULT_MIN_INTERVAL_MINUTES)
  })
})

describe('validateCron', () => {
  it('accepts a valid cron and rejects shape/timezone/parse/min-interval failures', () => {
    expect(() => validateCron('0 9 * * 1', 'UTC')).not.toThrow()
    expect(() => validateCron('0 9 * *', 'UTC')).toThrow(BadRequestError)
    expect(() => validateCron('0 9 * * 1', 'Not/AZone')).toThrow(BadRequestError)
    expect(() => validateCron('99 * * * *', 'UTC')).toThrow(BadRequestError)
    expect(() => validateCron('*/1 * * * *', 'UTC', 15)).toThrow(BadRequestError)
  })
})
