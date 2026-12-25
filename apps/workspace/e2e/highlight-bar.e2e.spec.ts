import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwind from '@tailwindcss/postcss'
import postcss from 'postcss'
import { chromium, type Browser } from 'playwright-core'
import { chromiumPath } from '../../../scripts/browser/chromium.mjs'

declare const Bun: {
  build(options: Record<string, unknown>): Promise<{
    success: boolean
    logs: readonly unknown[]
    outputs: readonly { path: string; text(): Promise<string> }[]
  }>
}

const APP = fileURLToPath(new URL('..', import.meta.url))
const PAGE = `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script>globalThis.process = { env: {} }</script><script type="module" src="/highlight-bar.harness.js"></script></body></html>`
const LABEL = 'In Archicad hervorgehoben'
const SMALLEST_PALETTE = 320
const PALETTE = 400
const DESK = 1280
const BAR_PADDING = 16

type Served = ReadonlyMap<string, { contentType: string; body: string }>

async function builtFiles(): Promise<Served> {
  const build = await Bun.build({
    entrypoints: [fileURLToPath(import.meta.resolve('./highlight-bar.harness'))],
    target: 'browser',
    splitting: true,
    conditions: ['production'],
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  if (!build.success) throw new AggregateError(build.logs, 'The harness did not bundle')
  const scripts = await Promise.all(
    build.outputs
      .filter(({ path }) => path.endsWith('.js'))
      .map(async (output) => [`/${basename(output.path)}`, { contentType: 'text/javascript', body: await output.text() }] as const)
  )
  const { css } = await postcss([tailwind({ base: APP })]).process("@import './app/globals.css';", { from: `${APP}highlight.css` })
  return new Map([...scripts, ['/app.css', { contentType: 'text/css', body: css }], ['/', { contentType: 'text/html', body: PAGE }]])
}

interface Bar {
  height: number
  button: { height: number; middle: number; text: string }
  label: { middle: number; shown: 'whole' | 'none' | 'cut' }
}

describe('the highlight bar above the message field', () => {
  let browser: Browser
  let files: Served

  beforeAll(async () => {
    files = await builtFiles()
    browser = await chromium.launch({ executablePath: chromiumPath({ own: chromium.executablePath() }) })
  })
  afterAll(() => browser?.close())

  const barAt = async (width: number): Promise<Bar> => {
    const page = await browser.newPage({ viewport: { width, height: 400 } })
    await page.route('**/*', (route) => route.fulfill(files.get(new URL(route.request().url()).pathname) ?? { status: 404, json: {} }))
    await page.goto('http://highlight.test/')
    await page.getByTestId('highlight-in-program').waitFor()
    const bar = await page.getByTestId('highlight-in-program').evaluate((element) => {
      const middle = (box: DOMRect): number => Math.round(box.top + box.height / 2)
      const button = element.querySelector('button')!.getBoundingClientRect()
      const slot = element.querySelector('[data-testid="highlight-label"]')!
      const room = slot.getBoundingClientRect()
      const words = slot.lastElementChild!.getBoundingClientRect()
      const inside = words.top >= room.top && words.bottom <= room.bottom && words.left >= room.left && words.right <= room.right + 0.5
      const below = words.top >= room.bottom
      return {
        height: Math.round(element.getBoundingClientRect().height),
        button: { height: Math.round(button.height), middle: middle(button), text: element.querySelector('button')!.textContent ?? '' },
        label: { middle: middle(room), shown: inside ? 'whole' : below ? 'none' : 'cut' },
      } as const
    })
    await page.close()
    return bar
  }

  for (const width of [300, SMALLEST_PALETTE, PALETTE]) {
    it(`in a palette ${width} px wide, it stays one row as high as its button, and the label is whole on that row or not there`, async () => {
      const bar = await barAt(width)
      expect(bar.button.text).toBe('Hervorhebung beenden')
      expect(bar.height).toBe(bar.button.height + BAR_PADDING)
      expect(bar.label.middle).toBe(bar.button.middle)
      expect(bar.label.shown).not.toBe('cut')
    })
  }

  it('where the chat is wide, it says what is highlighted, on the same row as the button', async () => {
    const bar = await barAt(DESK)
    expect(bar.label.shown).toBe('whole')
    expect(bar.height).toBe(bar.button.height + BAR_PADDING)
  })

  it('names the highlight in its words even where they are out of sight, for a screen reader', async () => {
    const page = await browser.newPage({ viewport: { width: SMALLEST_PALETTE, height: 400 } })
    await page.route('**/*', (route) => route.fulfill(files.get(new URL(route.request().url()).pathname) ?? { status: 404, json: {} }))
    await page.goto('http://highlight.test/')
    expect(await page.getByTestId('highlight-in-program').getByText(LABEL).count()).toBe(1)
    await page.close()
  })
})
