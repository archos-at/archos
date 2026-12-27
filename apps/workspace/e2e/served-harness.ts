import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwind from '@tailwindcss/postcss'
import postcss from 'postcss'
import type { Browser, BrowserContextOptions, Page } from 'playwright-core'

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
const pageOf = (harness: string): string => `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script>globalThis.process = { env: {} }</script><script type="module" src="/${harness}.harness.js"></script></body></html>`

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

export type Served = ReadonlyMap<string, { contentType: string; body: string }>

/** The real components of `<harness>.harness.tsx`, bundled for a browser, with the app's own stylesheet. */
export async function servedHarness(harness: string): Promise<Served> {
  const build = await Bun.build({
    entrypoints: [fileURLToPath(import.meta.resolve(`./${harness}.harness`))],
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
  const { css } = await postcss([tailwind({ base: APP })]).process("@import './app/globals.css';", { from: `${APP}harness.css` })
  return new Map([...scripts, ['/app.css', { contentType: 'text/css', body: css }], ['/', { contentType: 'text/html', body: pageOf(harness) }]])
}

/** `answers` is the API the page sees: a path it does not name is a 404. */
export async function openHarness(browser: Browser, files: Served, options: BrowserContextOptions, hash = '', answers: (path: string, method: string, body: unknown) => unknown = () => undefined): Promise<Page> {
  const page = await browser.newPage(options)
  page.setDefaultTimeout(8000)
  await page.route('**/*', (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (files.has(pathname)) return route.fulfill(files.get(pathname))
    const answer = answers(pathname, request.method(), request.postDataJSON())
    return route.fulfill(answer === undefined ? { status: 404, json: {} } : { json: answer })
  })
  await page.goto(`http://harness.test/${hash}`)
  return page
}
