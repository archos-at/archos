import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwind from '@tailwindcss/postcss'
import postcss from 'postcss'
import { chromium, type Browser, type Page } from 'playwright-core'
import { chromiumPath } from '../../../scripts/browser/chromium.mjs'

declare const Bun: {
  build(options: Record<string, unknown>): Promise<{
    success: boolean
    logs: readonly unknown[]
    outputs: readonly { path: string; kind: string; text(): Promise<string> }[]
  }>
}

interface Plugins {
  onResolve(match: { filter: RegExp }, to: (asked: { path: string }) => { path: string; namespace: string }): void
  onLoad(match: { filter: RegExp; namespace: string }, load: (asked: { path: string }) => { contents: string; loader: string }): void
}

const APP = fileURLToPath(new URL('..', import.meta.url))
const PAGE = `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script>globalThis.process = { env: {} }</script><script type="module" src="/composer-question.harness.js"></script></body></html>`
const GAP_IN_ROW = 6

/** What Next's own compiler puts in place of these in the browser. */
const COMPILED_BY_NEXT: Readonly<Record<string, string>> = {
  'server-only': '',
  'next/font/local': 'export default () => ({ className: "", variable: "", style: {} })',
}
const asNextCompiles = {
  name: 'as-next-compiles',
  setup(build: Plugins): void {
    build.onResolve({ filter: /^(server-only|next\/font\/local)$/ }, ({ path }) => ({ path, namespace: 'next' }))
    build.onLoad({ filter: /.*/, namespace: 'next' }, ({ path }) => ({ contents: COMPILED_BY_NEXT[path] ?? '', loader: 'js' }))
  },
}

type Served = ReadonlyMap<string, { contentType: string; body: string }>

async function builtFiles(): Promise<Served> {
  const build = await Bun.build({
    entrypoints: [fileURLToPath(import.meta.resolve('./composer-question.harness'))],
    target: 'browser',
    splitting: true,
    conditions: ['production'],
    plugins: [asNextCompiles],
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  if (!build.success) throw new AggregateError(build.logs, 'The harness did not bundle')
  const scripts = await Promise.all(
    build.outputs
      .filter(({ path }) => path.endsWith('.js'))
      .map(async (output) => [`/${basename(output.path)}`, { contentType: 'text/javascript', body: await output.text() }] as const)
  )
  const { css } = await postcss([tailwind({ base: APP })]).process("@import './app/globals.css';", { from: `${APP}composer.css` })
  return new Map([...scripts, ['/app.css', { contentType: 'text/css', body: css }], ['/', { contentType: 'text/html', body: PAGE }]])
}

async function openQuestion(browser: Browser, files: Served): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  await page.route('**/*', (route) =>
    route.fulfill(files.get(new URL(route.request().url()).pathname) ?? { status: 404, json: {} })
  )
  await page.goto('http://composer.test/')
  await page.getByTestId('agent-questions').waitFor()
  return page
}

describe('a question of the agent on a phone', () => {
  let browser: Browser
  let files: Served

  beforeAll(async () => {
    files = await builtFiles()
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
