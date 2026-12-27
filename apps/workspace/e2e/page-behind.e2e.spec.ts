import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright-core'
import { chromiumPath } from '../../../scripts/browser/chromium.mjs'

declare const Bun: {
  build(options: Record<string, unknown>): Promise<{
    success: boolean
    logs: readonly unknown[]
    outputs: readonly { path: string; text(): Promise<string> }[]
  }>
}

interface TraceEvent {
  name: string
  args: { elementCount?: number }
}

const ROWS = 1000

async function longPage(): Promise<string> {
  const build = await Bun.build({
    entrypoints: [fileURLToPath(import.meta.resolve('./page-behind.harness'))],
    target: 'browser',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  if (!build.success) throw new AggregateError(build.logs, 'The harness did not bundle')
  const built = async (extension: string): Promise<string> => {
    const output = build.outputs.find(({ path }) => path.endsWith(extension))
    if (!output) throw new Error(`The harness built no ${extension}`)
    return output.text()
  }
  const script = (await built('.js')).replace(/<\/script/gi, '<\\/script')
  const css = await built('.css')
  return `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body><div id="root"></div><script type="module">${script}</script></body></html>`
}

async function mostElementsStyledAtOnce(browser: Browser, page: Page, act: () => Promise<void>): Promise<number> {
  await browser.startTracing(page, { categories: ['devtools.timeline'] })
  await act()
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0))))
  const { traceEvents } = JSON.parse((await browser.stopTracing()).toString()) as { traceEvents: TraceEvent[] }
  const passes = traceEvents.filter((event) => event.name === 'UpdateLayoutTree').map((event) => event.args.elementCount ?? 0)
  expect(passes.length).toBeGreaterThan(0)
  return Math.max(...passes)
}

describe('the page behind an open menu', () => {
  let browser: Browser
  let page: Page
  let html: string

  beforeAll(async () => {
    html = await longPage()
    browser = await chromium.launch({ executablePath: chromiumPath({ own: chromium.executablePath() }) })
  })
  afterAll(() => browser?.close())
  beforeEach(async () => {
    page = await browser.newPage()
    await page.setContent(html)
    await page.getByText(`Row ${ROWS - 1}`).waitFor()
  })

  const openMenu = async (): Promise<void> => {
    await page.getByRole('button', { name: 'Menu' }).click()
    await page.getByRole('menuitem', { name: 'Open' }).waitFor()
  }
  const pressBehind = async (): Promise<void> => {
    const box = await page.getByTestId('behind').boundingBox()
    if (!box) throw new Error('The button behind has no box')
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  }

  it('is not styled again when the menu opens or closes', async () => {
    expect(await mostElementsStyledAtOnce(browser, page, openMenu)).toBeLessThan(ROWS / 2)
    const close = async (): Promise<void> => {
      await page.keyboard.press('Escape')
      await page.getByRole('menuitem').waitFor({ state: 'detached' })
    }
    expect(await mostElementsStyledAtOnce(browser, page, close)).toBeLessThan(ROWS / 2)
  })

  it('does not receive the press that closes the menu', async () => {
    await openMenu()
    await pressBehind()
    await page.getByRole('menuitem').waitFor({ state: 'detached' })
    expect(await page.getByTestId('behind').textContent()).toBe('0')
    await pressBehind()
    expect(await page.getByTestId('behind').textContent()).toBe('1')
  })

  describe('under a finger', () => {
    let phone: Page
    beforeEach(async () => {
      phone = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
      phone.setDefaultTimeout(3_000)
      await phone.setContent(html)
      await phone.getByText(`Row ${ROWS - 1}`).waitFor()
    })

    const tapMiddleOf = async (name: string | RegExp): Promise<void> => {
      const box = await phone.locator('button', { hasText: name }).or(phone.locator(`button[aria-label="${String(name)}"]`)).first().boundingBox()
      if (!box) throw new Error(`${String(name)} has no box`)
      await phone.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    }
    const layerListens = (): Promise<void> =>
      phone.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0))))
    const presses = (): Promise<string | null> => phone.getByTestId('behind').textContent()

    for (const [trigger, layer] of [
      ['Menu', '[role="menu"]'],
      ['Select', '[role="listbox"]'],
      ['Popover', '[data-slot="popover-content"]'],
    ] as const) {
      it(`${trigger}: a tap outside closes it and presses nothing, the next tap presses`, async () => {
        await tapMiddleOf(trigger)
        await phone.locator(layer).waitFor()
        await layerListens()
        await tapMiddleOf(/^0$/)
        await phone.locator(layer).waitFor({ state: 'detached' })
        expect(await presses()).toBe('0')
        await tapMiddleOf(/^0$/)
        expect(await presses()).toBe('1')
      })

      it(`${trigger}: a tap on its own button closes it and leaves it closed`, async () => {
        await tapMiddleOf(trigger)
        await phone.locator(layer).waitFor()
        await layerListens()
        await tapMiddleOf(trigger)
        await phone.locator(layer).waitFor({ state: 'detached' })
        await phone.waitForTimeout(300)
        expect(await phone.locator(layer).count()).toBe(0)
      })
    }

    const tapOn = async (testId: string): Promise<void> => {
      const box = await phone.getByTestId(testId).boundingBox()
      if (!box) throw new Error(`${testId} has no box`)
      await phone.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    }

    it('presses a button beside a popover that stays open for it', async () => {
      await phone.goto('about:blank#suggestions')
      await phone.setContent(html)
      await phone.getByText('Suggestions').waitFor()
      await tapOn('send')
      expect(await phone.getByTestId('send').textContent()).toBe('Sent 1')
      expect(await phone.getByText('Suggestions').count()).toBe(1)
    })

    it('closes a pinned preview by a tap on its own marker', async () => {
      await tapOn('marker')
      await phone.getByText('Preview').waitFor()
      await tapOn('marker')
      await phone.getByText('Preview').waitFor({ state: 'detached' })
    })

    it('counts one tap on the action of a toast while a menu is open', async () => {
      await tapOn('notify')
      await phone.getByRole('button', { name: 'Undo', exact: true }).waitFor()
      await tapMiddleOf('Menu')
      await phone.locator('[role="menu"]').waitFor()
      await phone.locator('[data-sonner-toast] [data-action]').tap()
      await phone.locator('[role="menu"]').waitFor({ state: 'detached' })
      expect(await phone.getByTestId('notify').textContent()).toBe('Undone 1')
    })
  })
})
