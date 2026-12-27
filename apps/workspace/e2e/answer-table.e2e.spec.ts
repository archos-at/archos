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
<link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script>globalThis.process = { env: {} }</script><script type="module" src="/answer-table.harness.js"></script></body></html>`
const PALETTES = [300, 340, 400] as const
const WITHOUT_HYPHENATION = '* { hyphens: manual !important; }'

type Served = ReadonlyMap<string, { contentType: string; body: string }>

async function builtFiles(): Promise<Served> {
  const build = await Bun.build({
    entrypoints: [fileURLToPath(import.meta.resolve('./answer-table.harness'))],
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
  const { css } = await postcss([tailwind({ base: APP })]).process("@import './app/globals.css';", { from: `${APP}answer-table.css` })
  return new Map([...scripts, ['/app.css', { contentType: 'text/css', body: css }], ['/', { contentType: 'text/html', body: PAGE }]])
}

interface Laid {
  stack: string | null
  table: number
  room: number
  rows: number
}

describe('an answer table in the palette', () => {
  let browser: Browser
  let files: Served

  beforeAll(async () => {
    files = await builtFiles()
    browser = await chromium.launch({ executablePath: chromiumPath({ own: chromium.executablePath() }) })
  })
  afterAll(() => browser?.close())

  const laidOut = async (table: 'rooms' | 'wide', width: number): Promise<Laid> => {
    const page = await browser.newPage({ viewport: { width, height: 800 } })
    await page.route('**/*', (route) => route.fulfill(files.get(new URL(route.request().url()).pathname) ?? { status: 404, json: {} }))
    await page.goto(`http://table.test/?table=${table}`)
    await page.addStyleTag({ content: WITHOUT_HYPHENATION })
    await page.locator('table').waitFor()
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(50)
    const laid = await page.locator('table').evaluate((element: HTMLTableElement) => ({
      stack: element.getAttribute('data-stack'),
      table: element.offsetWidth,
      room: element.closest<HTMLElement>('[data-table-scroller]')!.clientWidth,
      rows: element.querySelectorAll('tbody > tr').length,
    }))
    await page.close()
    return laid
  }

  for (const width of PALETTES) {
    it(`${width} px wide, keeps three columns of rooms a table with no sideways scroll, though no word may be hyphenated`, async () => {
      const laid = await laidOut('rooms', width)
      expect(laid.rows).toBe(20)
      expect(laid.stack).toBeNull()
      expect(laid.table).toBeLessThanOrEqual(laid.room)
    })
  }

  it('300 px wide, takes six columns apart into a list, since they cannot fit side by side', async () => {
    expect((await laidOut('wide', 300)).stack).toBe('phone')
  })
})
