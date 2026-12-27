import { expect, test } from 'vitest'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { createTranslator } from '@/i18n/translate'
import type { InboxItemView } from '@/lib/inbox/types'
import { askersOf } from './inbox-askers'
import { headlineOf } from './inbox-headline'

const item = (id: string, overrides: Partial<InboxItemView> = {}): InboxItemView =>
  ({ id, type: 'annotation.assigned_to_you', actionable: true, state: 'unread', matterKey: id, askedBy: 'anna', askedByName: 'Anna', dueOn: null, createdAt: '2026-12-10T09:00:00Z', updatedAt: '2026-12-10T09:00:00Z', ...overrides }) as InboxItemView
const de = createTranslator(collaborationCopy.messages.de)
const agent = (id: string) => item(id, { askedBy: null, askedByName: null })

test('the bell counts who waits; where they wait with more requests, the head says how many, so the bell and the list agree', () => {
  expect(headlineOf(askersOf([agent('a'), agent('b'), agent('c'), agent('d')], []), de)).toMatch(/^.+ wartet mit 4 Anfragen auf Sie$/)
  expect(headlineOf(askersOf([item('a'), item('b', { askedBy: 'bert', askedByName: 'Bert' }), item('c', { askedBy: 'bert', askedByName: 'Bert' })], []), de)).toBe('Zwei warten mit 3 Anfragen auf Sie')
})

test('a head with one request for each who waits names only who waits', () => {
  expect(headlineOf(askersOf([item('a')], []), de)).toBe('Anna wartet auf Sie')
  expect(headlineOf(askersOf([item('a'), item('b', { askedBy: 'bert', askedByName: 'Bert' })], []), de)).toBe('Zwei warten auf Sie')
  expect(headlineOf([], de)).toBe('Niemand wartet auf Sie')
})
