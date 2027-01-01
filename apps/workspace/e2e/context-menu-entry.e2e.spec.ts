import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { chromium, type Browser } from 'playwright-core'
import { chromiumPath } from '../../../scripts/browser/chromium.mjs'
import { openHarness, servedHarness, type Served } from './served-harness'

const VIEWPORT = { width: 900, height: 600 }

const PRESSES = {
  'in open space': { x: 300, y: 100 },
  'where the bottom edge shifts it up': { x: 300, y: 560 },
  'where the right edge turns it round': { x: 860, y: 100 },
  'in the corner': { x: 860, y: 560 },
}

describe('a context menu on its way in', () => {
  let browser: Browser
  let files: Served

  beforeAll(async () => {
    files = await servedHarness('context-menu-entry')
    browser = await chromium.launch({ executablePath: chromiumPath({ own: chromium.executablePath() }) })
  })
  afterAll(() => browser?.close())

  it.each(Object.entries(PRESSES))('stays open with no entry under the pointer at any moment, %s', async (_, press) => {
    const page = await openHarness(browser, files, { viewport: VIEWPORT })
    await page.getByTestId('ground').waitFor()
    const devtools = await page.context().newCDPSession(page)
    await devtools.send('Animation.enable')
    await devtools.send('Animation.setPlaybackRate', { playbackRate: 0 })
    await page.mouse.move(press.x, press.y)
    await page.mouse.down({ button: 'right' })
    const under = await page.getByRole('menu').evaluate((menu, { x, y }) => {
      const entrances = menu.getAnimations()
      for (const entrance of entrances) entrance.pause()
      return [0, 0.25, 0.5, 0.75, 1].map((share) => {
        for (const entrance of entrances) entrance.currentTime = share * Number(entrance.effect?.getTiming().duration)
        return { moving: entrances.length > 0, entry: document.elementFromPoint(x, y)?.closest('[role="menuitem"]')?.textContent ?? null }
      })
    }, press)
    expect(under).toEqual(under.map(() => ({ moving: true, entry: null })))
    await page.mouse.up({ button: 'right' })
    expect(await page.getByRole('menu').getAttribute('data-state')).toBe('open')
    await page.close()
  })
})
