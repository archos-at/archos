// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { chromiumExecutable, requireFreeDisk } from './capture-browser.mjs'

const only = (...paths) => (path) => paths.includes(path)

describe('the browser a capture runs in', () => {
  it('is the one named, then Playwright’s own, then the one the image ships', () => {
    const env = { PLAYWRIGHT_BROWSERS_PATH: '/browsers' }
    const pick = (exists, explicit) => chromiumExecutable({ explicit, env, own: '/own/chrome', exists })
    expect(pick(only('/named', '/own/chrome', '/browsers/chromium'), '/named')).toBe('/named')
    expect(pick(only('/own/chrome', '/browsers/chromium'))).toBe('/own/chrome')
    expect(pick(only('/browsers/chromium'))).toBe('/browsers/chromium')
  })

  it('says how to get one when there is none', () => {
    expect(() => chromiumExecutable({ env: {}, own: '/own/chrome', exists: () => false })).toThrow('playwright-core install chromium')
  })

  it('refuses a full disk by its name, which Chromium reports as a crashed page', () => {
    expect(() => requireFreeDisk('/work', 1024, () => 12)).toThrow('only 12 MB free under /work')
    expect(() => requireFreeDisk('/work', 1024, () => 1024)).not.toThrow()
  })
})
