import { describe, expect, test } from 'vitest'
import type { CreateJobInput } from '@/adapters/api/jobs-client'
import { changedAnswers } from './changed-answers'

const before: CreateJobInput = { name: 'Bericht', prompt: 'Fasse zusammen.', scheduleCron: '0 7 * * 1', scheduleTimezone: 'Europe/Vienna', dueAt: null }

describe('changedAnswers', () => {
  test('is empty when nothing changed', () => {
    expect(changedAnswers(before, { ...before })).toEqual({})
  })

  test('names only what changed', () => {
    expect(changedAnswers(before, { ...before, name: 'Wochenbericht' })).toEqual({ name: 'Wochenbericht' })
  })

  test('keeps together what says when', () => {
    expect(changedAnswers(before, { ...before, scheduleCron: '0 8 * * 1' })).toEqual({ scheduleCron: '0 8 * * 1', scheduleTimezone: 'Europe/Vienna', dueAt: null })
  })
})
