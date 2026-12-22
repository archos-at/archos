import { describe, expect, test } from 'vitest'
import { SIDEBAR_WIDTH_MAX, railFromCookie } from './sidebar-memory'

describe('the rail the server draws', () => {
  test('is the one this browser left', () => {
    expect(railFromCookie('collapsed.300')).toEqual({ open: false, width: 300 })
    expect(railFromCookie('open.272')).toEqual({ open: true, width: 272 })
  })

  test('is never wider than a rail can be, and unknown for anything else', () => {
    expect(railFromCookie('open.9999')).toEqual({ open: true, width: SIDEBAR_WIDTH_MAX })
    for (const value of [undefined, '', 'open', 'open.wide', 'closed.272', 'open.272;x']) expect(railFromCookie(value)).toBeUndefined()
  })
})
