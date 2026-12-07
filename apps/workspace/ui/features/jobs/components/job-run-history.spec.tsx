import { beforeEach, describe, expect, test, vi } from 'vitest'
import { runTimeLabel } from './job-run-history'

const listJobRuns = vi.hoisted(() => vi.fn())
vi.mock('@/adapters/api/jobs-client', () => ({ listJobRuns }))

beforeEach(() => {
  listJobRuns.mockReset()
})

describe('when a run happened', () => {
  const now = Date.parse('2026-10-15T12:00:00Z')

  test('is relative for the past week', () => {
    expect(runTimeLabel('2026-10-10T12:00:00Z', 'de', now)).toMatch(/Tagen/)
  })

  test('is the date after it, because the title that carried it is not on a phone', () => {
    expect(runTimeLabel('2026-09-20T12:00:00Z', 'de', now)).toMatch(/20\.09\.2026/)
  })
})
