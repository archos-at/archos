// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { requireFreeDisk } from './capture-browser.mjs'

describe('the browser a capture runs in', () => {
  it('refuses a full disk by its name, which Chromium reports as a crashed page', () => {
    expect(() => requireFreeDisk('/work', 1024, () => 12)).toThrow('only 12 MB free under /work')
    expect(() => requireFreeDisk('/work', 1024, () => 1024)).not.toThrow()
  })
})
