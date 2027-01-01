import { describe, expect, test } from 'vitest'
import { freshList } from './fresh-list'

const row = (id: string, name = 'read') => ({ id, name })

describe('freshList', () => {
  test('takes the list as read when nothing changed on this side', () => {
    expect(freshList([row('a', 'shown'), row('gone')], [row('b'), row('a')], () => false)).toEqual([row('b'), row('a')])
  })

  test('keeps what changed meanwhile, and what the list does not know yet', () => {
    const shown = [row('new', 'shown'), row('a', 'shown'), row('b', 'shown')]
    expect(freshList(shown, [row('b'), row('a')], (id) => id !== 'b')).toEqual([row('new', 'shown'), row('b'), row('a', 'shown')])
  })
})
