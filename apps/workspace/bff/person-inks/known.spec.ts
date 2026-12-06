import { afterEach, describe, expect, it } from 'vitest'
import { forgetInksForTests, knownInk, rememberInks } from './known'

const sheet = () => document.getElementById('person-inks')?.textContent ?? ''

afterEach(() => forgetInksForTests())

describe('the browser’s inks', () => {
  it('knows nobody before a response names them, so everyone is drawn neutral', () => {
    expect(knownInk('user_anna')).toBeNull()
    expect(sheet()).toBe('')
  })

  it('names each person’s ink on :root once a response carries it, in all three families', () => {
    rememberInks({ user_anna: 3 })

    expect(knownInk('user_anna')).toBe(3)
    expect(sheet()).toBe(
      ':root{--ink-of-user_5f_anna:var(--person-ink-3);--paper-ink-of-user_5f_anna:var(--person-paper-ink-3);--tint-of-user_5f_anna:var(--person-tint-3);}'
    )
  })

  it('keeps what it learned from every source in one sheet, and passes over a person whose ink did not come', () => {
    rememberInks([
      ['user_anna', 1],
      ['guest_00000000-0000-4000-8000-000000000001', null],
    ])
    rememberInks([['guest_00000000-0000-4000-8000-000000000002', 7]])

    expect(knownInk('guest_00000000-0000-4000-8000-000000000001')).toBeNull()
    expect(document.querySelectorAll('#person-inks')).toHaveLength(1)
    expect(sheet()).toContain('--ink-of-user_5f_anna:var(--person-ink-1)')
    expect(sheet()).toContain('--ink-of-guest_5f_00000000-0000-4000-8000-000000000002:var(--person-ink-7)')
  })

  it('writes nothing that is not an ink', () => {
    rememberInks([['user_anna', 8], ['user_bert', 2.5]])

    expect(sheet()).toBe('')
  })
})
