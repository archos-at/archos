import { describe, expect, test } from 'vitest'
import {
  addDays,
  BLOCK_MINUTES,
  buildTimetable,
  placeableSchedules,
  segmentIndexFor,
  seriesColorsFor,
  startOfWeek,
} from './timetable'
import type { Occurrence } from './occurrences'

const at = (weekStart: Date, day: number, hour: number, minute = 0, jobId = 'j1'): Occurrence => {
  const date = addDays(weekStart, day)
  date.setHours(hour, minute, 0, 0)
  return { jobId, at: date }
}

describe('startOfWeek', () => {
  test('Sunday belongs to the week that started six days ago, not to the next one', () => {
    const monday = startOfWeek(new Date(2026, 8, 20, 23, 30))
    expect(monday.getDate()).toBe(14)
  })

  test('is idempotent — a Monday is already the start of its week', () => {
    const monday = startOfWeek(new Date(2026, 8, 14, 9, 0))
    expect(startOfWeek(monday).getTime()).toBe(monday.getTime())
  })
})

describe('buildTimetable columns', () => {
  const weekStart = startOfWeek(new Date(2026, 8, 14))

  test('puts a firing in the column of the calendar day it falls on', () => {
    const { days } = buildTimetable([at(weekStart, 2, 6)], weekStart)
    expect(days[2].blocks).toHaveLength(1)
    expect(days[2].blocks[0].startMinute).toBe(6 * 60)
    expect(days.filter((day) => day.blocks.length > 0)).toHaveLength(1)
  })

  test('drops anything outside the shown week rather than folding it into an edge', () => {
    const before = { jobId: 'j1', at: addDays(weekStart, -1) }
    const after = { jobId: 'j1', at: addDays(weekStart, 8) }
    const { days } = buildTimetable([before, after], weekStart)
    expect(days.every((day) => day.blocks.length === 0)).toBe(true)
  })
})

describe('lane packing', () => {
  const weekStart = startOfWeek(new Date(2026, 8, 14))

  test('firings at the same minute get one column each, all the same width', () => {
    const { days } = buildTimetable(
      [at(weekStart, 0, 6, 0, 'a'), at(weekStart, 0, 6, 0, 'b'), at(weekStart, 0, 6, 0, 'c')],
      weekStart,
    )
    const blocks = days[0].blocks
    expect(blocks.map((block) => block.lane).sort()).toEqual([0, 1, 2])
    expect(blocks.every((block) => block.lanes === 3)).toBe(true)
  })

  test('firings inside the block window still count as a collision', () => {
    const { days } = buildTimetable(
      [at(weekStart, 0, 6, 0, 'a'), at(weekStart, 0, 6, BLOCK_MINUTES - 1, 'b')],
      weekStart,
    )
    expect(days[0].blocks.every((block) => block.lanes === 2)).toBe(true)
  })
})

describe('the hour band', () => {
  const weekStart = startOfWeek(new Date(2026, 8, 14))

  test('every placed block falls inside a segment — the grid draws all of them', () => {
    const { segments, days } = buildTimetable(
      [at(weekStart, 0, 6), at(weekStart, 1, 16, 30), at(weekStart, 2, 21)],
      weekStart,
    )
    for (const day of days) {
      for (const block of day.blocks) {
        expect(segmentIndexFor(segments, block.startMinute)).toBeGreaterThanOrEqual(0)
      }
    }
  })
})

describe('placeableSchedules', () => {
  const job = (
    id: string,
    over: Partial<{ scheduleCron: string | null; dueAt: string | null; enabled: boolean }> = {},
  ) => ({ id, scheduleCron: null, dueAt: null, enabled: true, ...over })

  test('the order is the id, so a rename never moves a colour', () => {
    const jobs = [job('c', { scheduleCron: '0 6 * * 1' }), job('a', { scheduleCron: '0 7 * * 1' })]
    expect(placeableSchedules(jobs).map((j) => j.id)).toEqual(['a', 'c'])
  })
})

describe('seriesColorsFor', () => {
  const weekly = (id: string) => ({ id, scheduleCron: '0 6 * * 1', dueAt: null, enabled: true })

  test('a one-shot takes a slot rather than shifting everyone else’s', () => {
    const colors = seriesColorsFor(
      [weekly('a'), { id: 'b', scheduleCron: null, dueAt: '2026-10-02T07:00:00.000Z', enabled: true }, weekly('c')],
      8,
    )
    expect(colors.get('a')).toBe('var(--chart-series-1)')
    expect(colors.get('b')).toBe('var(--chart-series-2)')
    expect(colors.get('c')).toBe('var(--chart-series-3)')
  })

  test('past the palette everything shares one tone, and a manual task has none', () => {
    const many = Array.from({ length: 4 }, (_, i) => weekly(`job-${i}`))
    const colors = seriesColorsFor([...many, { id: 'manual', scheduleCron: null, dueAt: null, enabled: true }], 3)
    expect(colors.get('job-3')).toBe('var(--chart-series-other)')
    expect(colors.has('manual')).toBe(false)
  })
})
