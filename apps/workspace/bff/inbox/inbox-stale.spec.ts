import { expect, test } from 'vitest'
import { isStale, STALE_AFTER_DAYS } from './inbox-stale'

const NOW = Date.parse('2027-01-14T08:00:00Z')
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString()

test('a proposal nobody took up lies there after two weeks, not before', () => {
  expect(isStale({ type: 'agent.proposal_waiting', dueOn: null, updatedAt: daysAgo(STALE_AFTER_DAYS + 1) }, NOW)).toBe(true)
  expect(isStale({ type: 'agent.proposal_waiting', dueOn: null, updatedAt: daysAgo(STALE_AFTER_DAYS - 1) }, NOW)).toBe(false)
})

test('what a colleague asked never grows old, nor does what has a date', () => {
  expect(isStale({ type: 'mention.requested', dueOn: null, updatedAt: daysAgo(90) }, NOW)).toBe(false)
  expect(isStale({ type: 'agent.proposal_waiting', dueOn: '2027-02-01', updatedAt: daysAgo(90) }, NOW)).toBe(false)
})
