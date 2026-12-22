import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright-core'
import { chromiumPath } from '../../../scripts/chromium.mjs'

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
})
