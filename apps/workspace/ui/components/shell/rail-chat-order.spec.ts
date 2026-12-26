import { describe, expect, test } from 'vitest'
import type { ConversationActivity } from '@/lib/turns/conversation-activity'
import { callingRows, keepPlaces, railChatsOf } from './rail-chat-order'

const row = (id: string, activity: ConversationActivity | null = null) => ({ id, activity })
const ids = (rows: readonly { id: string }[]) => rows.map((one) => one.id).join(' ')
const list = (names: string) => names.split(' ').map((name) => row(name.replace(/[?!*]$/, ''), name.endsWith('?') ? 'waiting' : name.endsWith('!') ? 'failed' : name.endsWith('*') ? 'answered' : null))

describe('which chats the rail shows, and in what order', () => {
  test.each([
    ['the newest, up to the limit', 'a b c d', '', 'a b c'],
    ['a waiting or a failed one first, however old, in the order of time', 'a b c d? e!', '', 'd e a'],
    ['an unread answer keeps its place in time', 'a b* c d*', '', 'a b c'],
    ['all that need the person, even past the limit', 'a? b? c? d? e', '', 'a b c d'],
    ['the open one always: for it the last of the newest goes', 'a b c d e', 'e', 'a b e'],
    ['the open one among the newest costs nobody a place', 'a b c d e', 'b', 'a b c'],
    ['the open one past those that need the person', 'a? b? c? d e', 'e', 'a b c e'],
  ])('%s', (_name, newestFirst, open, shown) => {
    expect(ids(railChatsOf(list(newestFirst), 3, (one) => one.id === open))).toBe(shown)
  })
})

describe('rows under the hand', () => {
  test('none moves: news lands in its row, one that is gone leaves, a new one joins where it belongs', () => {
    const now = [row('c', 'waiting'), row('new'), row('a')]
    const shown = keepPlaces(['a', 'b', 'c'], now)
    expect(ids(shown)).toBe('a new c')
    expect(shown[2]!.activity).toBe('waiting')
  })
})

test('the chat the person has open calls nobody', () => {
  const rows = [
    { ...row('a', 'waiting'), current: true },
    { ...row('b', 'failed'), current: false },
    { ...row('c', 'answered'), current: false },
  ]
  expect(ids(callingRows(rows))).toBe('b')
})
