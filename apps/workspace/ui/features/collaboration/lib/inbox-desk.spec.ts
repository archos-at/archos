import { expect, test, vi, beforeEach, afterEach } from 'vitest'
import type { InboxItemView } from '@/lib/inbox/types'
import { waitingOf } from './inbox-desk'

const NOW = Date.parse('2027-01-14T08:00:00Z')
beforeEach(() => void vi.useFakeTimers({ now: NOW }))
afterEach(() => void vi.useRealTimers())

const at = (daysAgo: number) => new Date(NOW - daysAgo * 86_400_000).toISOString()
const item = (id: string, daysAgo: number, overrides: Partial<InboxItemView> = {}): InboxItemView =>
  ({ id, type: 'annotation.assigned_to_you', actionable: true, state: 'unread', matterKey: id, askedBy: 'anna', askedByName: 'Anna', dueOn: null, createdAt: at(daysAgo), updatedAt: at(daysAgo), ...overrides }) as InboxItemView
const proposal = (id: string, daysAgo: number, overrides: Partial<InboxItemView> = {}) => item(id, daysAgo, { type: 'agent.proposal_waiting', askedBy: null, askedByName: null, ...overrides })
const bert = { askedBy: 'bert', askedByName: 'Bert' }
const keys = (matters: readonly { key: string }[]) => matters.map((matter) => matter.key)

test('what is due by tomorrow leads, whoever asked, earliest first, and is not said twice', () => {
  const { pressing, others, askers } = waitingOf([item('later', 3, { dueOn: '2027-01-20' }), item('today', 1, { dueOn: '2027-01-14' }), item('late', 2, { ...bert, dueOn: '2027-01-10' })], [], NOW)
  expect(pressing.map(({ asker, matter }) => [asker.name, matter.key])).toEqual([['Bert', 'late'], ['Anna', 'today']])
  expect(others.map((asker) => [asker.name, keys(asker.matters)])).toEqual([['Anna', ['later']]])
  expect(askers).toHaveLength(2)
})

test('with one person waiting the order alone says what is due', () => {
  const { pressing, others } = waitingOf([item('b', 1), item('a', 2, { dueOn: '2027-01-10' })], [], NOW)
  expect(pressing).toEqual([])
  expect(keys(others[0]!.matters)).toEqual(['a', 'b'])
})

test('old proposals lie apart and nobody is said to wait with them', () => {
  const { askers, stale } = waitingOf([proposal('old', 60), item('ask', 60)], [], NOW)
  expect(askers.map((asker) => asker.name)).toEqual(['Anna'])
  expect(keys(stale)).toEqual(['old'])
})

test('an old proposal asked for again this week still waits', () => {
  const { stale, askers } = waitingOf([proposal('old', 60, { matterKey: 'same' }), proposal('new', 2, { matterKey: 'same' })], [], NOW)
  expect(stale).toEqual([])
  expect(askers[0]!.matters[0]!.requests).toHaveLength(2)
})

test('a colleague’s question of today stands before one that has waited, and the agent after both', () => {
  const { others } = waitingOf([proposal('p', 1), item('old', 5), item('now', 0.1, { ...bert, type: 'mention.requested' })], [], NOW)
  expect(others.map((asker) => asker.name)).toEqual(['Bert', 'Anna', null])
})
