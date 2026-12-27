// @vitest-environment node
import { expect, test } from 'vitest'
import { runOutcome, waitsForPerson } from './run-outcome'

const approval = (state: 'open' | 'filed' | 'rejected') => ({ state, format: 'excel' as const, approverUserId: 'u', approverName: null, folder: null })

test('a finished run says what became of its result, a run under way says its own state', () => {
  expect(runOutcome({ status: 'succeeded', approval: approval('open') })).toBe('approval')
  expect(runOutcome({ status: 'succeeded', approval: approval('filed') })).toBe('filed')
  expect(runOutcome({ status: 'succeeded', approval: approval('rejected') })).toBe('rejected')
  expect(runOutcome({ status: 'succeeded', approval: null })).toBe('succeeded')
  expect(runOutcome({ status: 'waiting', approval: approval('open') })).toBe('waiting')
})

test('a person is waited for by a question and by an approval', () => {
  expect(waitsForPerson({ status: 'waiting' })).toBe(true)
  expect(waitsForPerson({ status: 'succeeded', approval: approval('open') })).toBe(true)
  expect(waitsForPerson({ status: 'succeeded', approval: approval('filed') })).toBe(false)
})
