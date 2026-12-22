import { expect, test } from 'vitest'
import type { InboxItemView } from '@/lib/inbox/types'
import { sectionsOf } from './inbox-sections'
import type { InboxTab } from './inbox-tabs'

const TODAY = '2026-12-22'
const item = (id: string, overrides: Partial<InboxItemView>): InboxItemView =>
  ({ id, actionable: true, archived: false, state: 'read', updatedAt: '2026-12-22T09:00:00Z', dueOn: null, snoozedUntil: null, doneAt: null, ...overrides }) as InboxItemView
const cut = (tab: InboxTab, items: InboxItemView[]): string[] => sectionsOf(tab, items, TODAY).map(({ key, items: own }) => `${key}: ${own.map((one) => one.id).join(' ')}`)

test('what is to do falls into what has a due date and what has none', () => {
  expect(cut('waiting', [item('late', { dueOn: '2026-12-01' }), item('soon', { dueOn: '2027-01-10' }), item('free', {})])).toEqual(['dated: late soon', 'undated: free'])
})

test('updates go by the day they came, and what is done by the day it was finished', () => {
  const days = ['2026-12-22', '2026-12-21', '2026-12-17', '2026-11-01'].map((day) => `${day}T09:00:00Z`)
  const expected = ['today: 0', 'yesterday: 1', 'week: 2', 'older: 3']
  expect(cut('news', days.map((updatedAt, index) => item(String(index), { updatedAt })))).toEqual(expected)
  expect(cut('done', days.map((doneAt, index) => item(String(index), { doneAt, archived: true })))).toEqual(expected)
})

test('what was put off goes by the day it is back', () => {
  const days = ['2026-12-22', '2026-12-23', '2026-12-26', '2027-02-01'].map((day) => `${day}T09:00:00Z`)
  expect(cut('later', days.map((snoozedUntil, index) => item(String(index), { snoozedUntil })))).toEqual(['today: 0', 'tomorrow: 1', 'nextWeek: 2', 'further: 3'])
})

test('keeps the order it was given, so the keyboard walks what the eye reads', () => {
  const given = [item('a', { dueOn: '2026-12-01' }), item('b', {}), item('c', {})]
  expect(sectionsOf('waiting', given, TODAY).flatMap((section) => section.items)).toEqual(given)
})
