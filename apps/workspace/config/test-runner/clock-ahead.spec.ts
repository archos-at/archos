import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { runClockAhead } from './clock-ahead'

const DAY_MS = 86_400_000
const realDate = globalThis.Date
const realNow = Date.now

describe('the clock a pull request runs its specs under', () => {
  let before: number
  beforeAll(() => {
    before = realNow()
    runClockAhead(1000, 'bff/a.spec.ts')
  })
  afterAll(() => {
    globalThis.Date = realDate
    Date.now = realNow
  })

  it('is days ahead wherever a spec did not pin it', () => {
    expect(Date.now() - before).toBeGreaterThanOrEqual(1000 * DAY_MS)
    expect(new Date().getTime() - before).toBeGreaterThanOrEqual(1000 * DAY_MS)
    expect(new Date()).toBeInstanceOf(Date)
  })

  it('leaves a pinned clock and a given date alone', () => {
    expect(new Date('2026-01-02T00:00:00Z').toISOString()).toBe('2026-01-02T00:00:00.000Z')
    vi.setSystemTime(new Date('2026-01-02T00:00:00Z'))
    expect(new Date().toISOString()).toBe('2026-01-02T00:00:00.000Z')
    expect(Date.now()).toBe(Date.UTC(2026, 0, 2))
  })

  it('keeps the real clock beside a real database', () => {
    const shifted = globalThis.Date
    runClockAhead(1000, 'bff/a.integration.spec.ts')
    expect(globalThis.Date).toBe(shifted)
  })
})
