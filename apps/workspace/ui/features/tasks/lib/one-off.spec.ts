/**
 * @vitest-environment node
 */

import { expect, test } from 'vitest'
import { SCHEDULE_SKIPPED_BECAUSE } from '@/lib/projects/project-status'
import { hadItsTurn, isDone } from './one-off'

const past = '2026-12-01T08:00:00.000Z'
const ran = { enabled: true, scheduleCron: null, dueAt: past, nextRunAt: null, lastRunAt: past }

test('a one-off is done once its run succeeded', () => {
  expect(isDone(ran, { status: 'succeeded', error: null })).toBe(true)
})

test('one that failed or still runs had its turn and is not done', () => {
  for (const status of ['running', 'failed', 'error'] as const) {
    expect(hadItsTurn(ran, { status, error: null })).toBe(true)
    expect(isDone(ran, { status, error: null })).toBe(false)
  }
})

test('one whose run is not known had its turn, and nobody claims it worked', () => {
  expect(hadItsTurn(ran, null)).toBe(true)
  expect(isDone(ran, null)).toBe(false)
})

test('one still to come, paused, recurring or held back with its project has its turn ahead', () => {
  expect(hadItsTurn({ ...ran, nextRunAt: past }, null)).toBe(false)
  expect(hadItsTurn({ ...ran, enabled: false }, null)).toBe(false)
  expect(hadItsTurn({ ...ran, scheduleCron: '0 7 * * 1' }, null)).toBe(false)
  expect(hadItsTurn(ran, { status: 'skipped', error: SCHEDULE_SKIPPED_BECAUSE.paused })).toBe(false)
})
