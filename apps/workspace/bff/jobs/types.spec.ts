/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import {
  createJobSchema,
  KNOWLEDGE_SOURCE_ID,
  withAlwaysOnSources,
  RIS_SOURCE_ID,
} from './types'

const base = { name: 'Weekly run', prompt: 'Fasse die Woche zusammen.' as const }

describe('createJobSchema', () => {
  it('rejects an invalid cron and an unknown timezone', () => {
    expect(() => createJobSchema.parse({ ...base, scheduleCron: '0 9 * *' })).toThrow()
    expect(() => createJobSchema.parse({ ...base, scheduleTimezone: 'Not/AZone' })).toThrow()
  })

  it('accepts a valid 5-field cron with an IANA timezone', () => {
    const parsed = createJobSchema.parse({
      ...base,
      scheduleCron: '0 9 * * 1',
      scheduleTimezone: 'Europe/Vienna',
    })
    expect(parsed.scheduleCron).toBe('0 9 * * 1')
  })
})

describe('withAlwaysOnSources', () => {
  it('keeps null (all sources) as null', () => {
    expect(withAlwaysOnSources(null)).toBeNull()
  })

  it('prepends every always-on source when absent, including for an empty list', () => {
    expect(withAlwaysOnSources([])).toEqual([KNOWLEDGE_SOURCE_ID, RIS_SOURCE_ID])
    expect(withAlwaysOnSources(['web_search'])).toEqual([
      KNOWLEDGE_SOURCE_ID,
      RIS_SOURCE_ID,
      'web_search',
    ])
  })

  it('adds only what is missing, and keeps what the caller already had', () => {
    expect(withAlwaysOnSources([KNOWLEDGE_SOURCE_ID, 'web_search'])).toEqual([
      RIS_SOURCE_ID,
      KNOWLEDGE_SOURCE_ID,
      'web_search',
    ])
  })
})

describe('when a job runs', () => {
  it('refuses a cron and a due date together, naming the field', () => {
    const result = createJobSchema.safeParse({
      ...base,
      scheduleCron: '0 8 * * 1',
      dueAt: '2026-10-02T07:00:00.000Z',
    })
    expect(result.success).toBe(false)
    expect(result.error?.issues[0].path).toEqual(['dueAt'])
  })
})
