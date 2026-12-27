import { describe, expect, test } from 'bun:test'
import copy from '../i18n/pages/architecture-ai'
import { MEASURED_NOW, measuredIn, MONTHS, NEVER_MEASURED, TASKS } from './architect-tasks'

describe('the figures the page on AI in architecture states', () => {
  test('nine of 24 tasks are measured now, fourteen never were', () => {
    expect([TASKS.length, MEASURED_NOW.length, NEVER_MEASURED.length]).toEqual([24, 9, 14])
  })

  test('six at the start, and the same nine since February 2026, joined once by winning new work', () => {
    expect(measuredIn(MONTHS[0])).toHaveLength(6)
    for (const month of MONTHS.slice(MONTHS.indexOf('2026-02'))) {
      const others = measuredIn(month).filter((task) => !MEASURED_NOW.includes(task))
      expect(measuredIn(month)).toEqual(expect.arrayContaining(MEASURED_NOW))
      expect(others.map(({ id }) => id)).toEqual(month === '2026-05' ? ['20482'] : [])
    }
  })

  test('every task has a name in both languages', () => {
    const ids = TASKS.map((task) => task.id).sort()
    for (const { tasks } of [copy.de, copy.en]) expect(Object.keys(tasks.names).sort()).toEqual(ids)
  })
})
