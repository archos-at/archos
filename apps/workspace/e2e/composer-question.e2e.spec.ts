import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { chromium, type Browser, type Page } from 'playwright-core'
import { chromiumPath } from '../../../scripts/browser/chromium.mjs'
import { openHarness, servedHarness, type Served } from './served-harness'

const GAP_IN_ROW = 6

async function openQuestion(browser: Browser, files: Served): Promise<Page> {
  const page = await openHarness(browser, files, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  await page.getByTestId('agent-questions').waitFor()
  return page
}

describe('a question of the agent on a phone', () => {
  let browser: Browser
  let files: Served

  beforeAll(async () => {
    files = await servedHarness('composer-question')
    browser = await chromium.launch({ executablePath: chromiumPath({ own: chromium.executablePath() }) })
  })
  afterAll(() => browser?.close())

  it('keeps every control under the field in one row, with no room left for one that is hidden', async () => {
    const page = await openQuestion(browser, files)
    const row = page.getByTestId('composer-writing').locator('textarea ~ div button').filter({ visible: true })
    const controls = await row.evaluateAll((buttons) =>
      buttons
        .map((button) => ({ name: button.getAttribute('aria-label') ?? button.textContent, box: button.getBoundingClientRect() }))
        .sort((one, other) => one.box.left - other.box.left)
        .map(({ name, box }) => ({ name, left: box.left, right: box.right, middle: Math.round(box.top + box.height / 2) }))
    )

    expect(controls.map(({ name }) => name)).toEqual([
      'Temporär chatten: einschalten',
      'Dateien anhängen',
      expect.stringMatching(/^Diktieren/),
      'Überspringen',
      'Antwort senden',
    ])
    expect(new Set(controls.map(({ middle }) => middle)).size).toBe(1)
    for (const [index, control] of controls.slice(1).entries()) {
      expect(control.left - controls[index].right).toBeLessThanOrEqual(GAP_IN_ROW)
    }
  })
})
