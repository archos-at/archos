import { expect, test } from 'vitest'
import type { InboxItemView } from '@/lib/inbox/types'
import { askersOf } from './inbox-askers'

const item = (id: string, overrides: Partial<InboxItemView> = {}): InboxItemView =>
  ({ id, type: 'annotation.assigned_to_you', actionable: true, state: 'unread', matterKey: id, askedBy: 'anna', askedByName: 'Anna', dueOn: null, createdAt: '2026-12-10T09:00:00Z', updatedAt: '2026-12-10T09:00:00Z', ...overrides }) as InboxItemView

test('everyone stands once, since their oldest open question', () => {
  const [anna, ...others] = askersOf([item('a'), item('b', { createdAt: '2026-12-01T09:00:00Z' })], [])
  expect(others).toEqual([])
  expect(anna).toMatchObject({ userId: 'anna', name: 'Anna', since: '2026-12-01T09:00:00Z', late: false })
  expect(anna?.matters.map((matter) => matter.key).sort()).toEqual(['a', 'b'])
})

test('whoever waits past their date comes first, then whoever waits longest', () => {
  const askers = askersOf(
    [
      item('new', { askedBy: 'new', createdAt: '2026-12-12T09:00:00Z' }),
      item('old', { askedBy: 'old', createdAt: '2026-12-02T09:00:00Z' }),
      item('late', { askedBy: 'late', createdAt: '2026-12-11T09:00:00Z', dueOn: '2020-01-01' }),
    ],
    []
  )
  expect(askers.map((asker) => [asker.key, asker.late])).toEqual([['late', true], ['old', false], ['new', false]])
})

test('what nobody in particular asked for is the agent’s', () => {
  expect(askersOf([item('a', { askedBy: null, askedByName: null }), item('b', { askedBy: undefined })], [])).toMatchObject([{ userId: null, name: null }])
})
