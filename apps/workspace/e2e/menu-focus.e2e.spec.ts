import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { chromium, type Browser, type Page } from 'playwright-core'
import { chromiumPath } from '../../../scripts/browser/chromium.mjs'
import { openHarness, servedHarness, type Served } from './served-harness'

/** Radix moves the focus a task after the key. */
const MOVED_MS = 30

const focused = (page: Page): Promise<{ name: string | null; outlined: boolean }> =>
  page.evaluate(async (wait) => {
    await new Promise((moved) => setTimeout(moved, wait))
    const row = document.activeElement
    return { name: row?.textContent ?? null, outlined: row !== null && getComputedStyle(row).outlineStyle !== 'none' }
  }, MOVED_MS)

describe('the row a menu stands on', () => {
  let browser: Browser
  let files: Served

  beforeAll(async () => {
    files = await servedHarness('menu-focus')
    browser = await chromium.launch({ executablePath: chromiumPath({ own: chromium.executablePath() }) })
  })
  afterAll(() => browser?.close())

  const open = (): Promise<Page> => openHarness(browser, files, { viewport: { width: 900, height: 600 } })

  it('has no outline under a mouse, and gets one from the keyboard', async () => {
    const page = await open()
    await page.getByRole('button', { name: 'Menu' }).click()
    await page.getByRole('menuitem', { name: 'Below' }).hover()
    expect(await focused(page)).toEqual({ name: 'Below', outlined: false })
    await page.getByRole('menuitemradio', { name: 'Large' }).click()
    expect(await focused(page)).toEqual({ name: 'Large', outlined: false })
    await page.keyboard.press('Home')
    expect(await focused(page)).toEqual({ name: 'Above', outlined: true })
    await page.close()
  })

  it('has no outline under a mouse in a select either', async () => {
    const page = await open()
    await page.getByRole('combobox', { name: 'Plain select' }).click()
    await page.getByRole('option', { name: 'Large' }).hover()
    expect(await focused(page)).toEqual({ name: 'Large', outlined: false })
    await page.close()
  })

  it('is one row for the arrow keys where it holds a choice, entered at what is chosen', async () => {
    const page = await open()
    await page.getByRole('button', { name: 'Menu' }).press('Enter')
    const names: (string | null)[] = []
    for (const key of ['ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'ArrowUp']) {
      await page.keyboard.press(key)
      names.push((await focused(page)).name)
    }
    expect(names).toEqual(['Medium', 'Large', 'Large', 'Medium', 'Below', 'Medium', 'Above'])
    await page.close()
  })

  it('stays open when a value is chosen, and shows it', async () => {
    const page = await open()
    await page.getByRole('button', { name: 'Menu' }).press('Enter')
    for (const key of ['ArrowDown', 'ArrowLeft', 'Enter']) {
      await page.keyboard.press(key)
      await focused(page)
    }
    expect(await page.getByRole('menuitemradio', { name: 'Small' }).getAttribute('aria-checked')).toBe('true')
    await page.close()
  })
})
