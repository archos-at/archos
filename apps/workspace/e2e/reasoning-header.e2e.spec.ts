import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { chromium, type Browser } from 'playwright-core'
import { chromiumPath } from '../../../scripts/browser/chromium.mjs'
import { openHarness, servedHarness, type Served } from './served-harness'

const SMALLEST_PALETTE = 320
const PALETTE = 380
const DESK = 760

describe('the header of an answer whose steps failed', () => {
  let browser: Browser
  let files: Served

  beforeAll(async () => {
    files = await servedHarness('reasoning-header')
    browser = await chromium.launch({ executablePath: chromiumPath({ own: chromium.executablePath() }) })
  })
  afterAll(() => browser?.close())

  const headerAt = async (width: number) => {
    const page = await openHarness(browser, files, { viewport: { width, height: 400 } })
    await page.getByTestId('derivation-warning').waitFor()
    const header = await page.evaluate(() => {
      const label = document.querySelector<HTMLElement>('[data-derivation-label]')
      const warning = document.querySelector<HTMLElement>('[data-testid="derivation-warning"]')
      if (!label || !warning) throw new Error('The header has no label or no warning')
      const shown = label.clientWidth === 0 ? 'none' : label.scrollWidth > label.clientWidth ? 'cut' : 'whole'
      return { label: shown, warningEndsInside: warning.getBoundingClientRect().right <= window.innerWidth, warning: warning.innerText.trim() }
    })
    await page.close()
    return header
  }

  it.each([SMALLEST_PALETTE, PALETTE])('leaves its label out whole at %i px, and keeps the warning', async (width) => {
    const header = await headerAt(width)
    expect(header).toMatchObject({ label: 'none', warningEndsInside: true })
    expect(header.warning).toMatch(/^2\sAbfragen in Archicad/)
  })

  it('shows its label whole beside the warning where both have room', async () => {
    expect(await headerAt(DESK)).toMatchObject({ label: 'whole', warningEndsInside: true })
  })
})
