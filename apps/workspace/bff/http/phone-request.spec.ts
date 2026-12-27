import { describe, expect, it } from 'vitest'
import { asksFromPhone } from './phone-request'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'
const ANDROID_TABLET = 'Mozilla/5.0 (Linux; Android 16; SM-X910) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'

describe('asksFromPhone', () => {
  it('takes the browser’s own word over its name', () => {
    expect(asksFromPhone(new Headers({ 'sec-ch-ua-mobile': '?1' }))).toBe(true)
    expect(asksFromPhone(new Headers({ 'sec-ch-ua-mobile': '?0', 'user-agent': IPHONE }))).toBe(false)
  })

  it('knows a phone by its name where the browser sends no hint, and no tablet or desktop', () => {
    expect(asksFromPhone(new Headers({ 'user-agent': IPHONE }))).toBe(true)
    expect(asksFromPhone(new Headers({ 'user-agent': ANDROID_TABLET }))).toBe(false)
    expect(asksFromPhone(new Headers())).toBe(false)
  })
})
