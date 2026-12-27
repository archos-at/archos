import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Frame, type Page } from 'playwright-core'
import { chromiumPath } from '../../../scripts/browser/chromium.mjs'
import { viewLibraryUrl, VIEW_LIBRARIES_ROOT } from '@/lib/html-views/libraries'
import { HTML_VIEW_DEFAULT_THEMES } from '@/lib/html-views/theme'
import type { HtmlViewAppearance } from '@/lib/html-views/protocol'

declare const Bun: {
  build(options: Record<string, unknown>): Promise<{
    success: boolean
    logs: readonly unknown[]
    outputs: readonly { text(): Promise<string> }[]
  }>
}

const HERE = dirname(fileURLToPath(import.meta.url))
const VIEW_LIBRARIES = join(HERE, '..', 'public', VIEW_LIBRARIES_ROOT)

const CHART_VIEW = `<!doctype html>
<html lang="de">
<body>
<div style="height:240px"><canvas id="rooms"></canvas></div>
<script src="${viewLibraryUrl('chart.js', 'chart.umd.min.js')}"></script>
<script>
  const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  new Chart(document.getElementById('rooms'), {
    type: 'bar',
    data: { labels: ['Wohnen', 'Bad'], datasets: [{ data: [32.4, 6.2], backgroundColor: token('--chart-1') }] },
    options: {
      maintainAspectRatio: false,
      animation: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: token('--foreground') }, title: { display: true, text: 'Raum', color: token('--foreground') } },
        y: { ticks: { color: token('--muted-foreground') }, title: { display: true, text: 'm²', color: token('--foreground') } },
      },
    },
  });
</script>
</body>
</html>`

async function bundleHarness(): Promise<string> {
  const build = await Bun.build({
    entrypoints: [fileURLToPath(import.meta.resolve('./html-view-theme.harness'))],
    target: 'browser',
    minify: false,
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  if (!build.success) throw new AggregateError(build.logs, 'The harness did not bundle')
  return build.outputs[0].text()
}

function page(script: string): string {
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"></head><body>
<div id="root"></div>
<script>window.__VIEW_HTML__ = ${JSON.stringify(CHART_VIEW).replace(/</g, '\\u003c')}</script>
<script type="module">${script.replace(/<\/script/gi, '<\\/script')}</script>
</body></html>`
}

async function eventually<T>(read: () => Promise<T>, accept: (value: T) => boolean, what: string): Promise<T> {
  const deadline = Date.now() + 8_000
  let last: T | undefined
  while (Date.now() < deadline) {
    try {
      last = await read()
      if (accept(last)) return last
    } catch {
      // the frame may be between documents
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error(`${what}: last read ${JSON.stringify(last)}`)
}

async function viewFrame(tab: Page): Promise<Frame> {
  const handle = await tab.waitForSelector('[data-testid="html-view-frame"][data-status="ready"]')
  const frame = await handle.contentFrame()
  if (!frame) throw new Error('The view frame has no document')
  return frame
}

interface AxisColours {
  xTitle: string
  xTicks: string
  yTitle: string
}

async function axisColours(tab: Page): Promise<AxisColours> {
  const frame = await viewFrame(tab)
  return frame.evaluate(() => {
    const chart = (window as unknown as { Chart: { getChart: (id: string) => { options: Record<string, never> } } })
      .Chart.getChart('rooms')
    const scales = chart.options.scales as Record<'x' | 'y', { ticks: { color: string }; title: { color: string } }>
    return { xTitle: scales.x.title.color, xTicks: scales.x.ticks.color, yTitle: scales.y.title.color }
  })
}

const expected = (appearance: HtmlViewAppearance): AxisColours => {
  const variables = HTML_VIEW_DEFAULT_THEMES[appearance].variables
  return { xTitle: variables['--foreground'], xTicks: variables['--foreground'], yTitle: variables['--foreground'] }
}

const same = (want: AxisColours) => (got: AxisColours) =>
  got.xTitle === want.xTitle && got.xTicks === want.xTicks && got.yTitle === want.yTitle

describe('an agent HTML chart view follows the app theme live', () => {
  let browser: Browser
  let server: Server
  let tab: Page

  beforeAll(async () => {
    const html = page(await bundleHarness())
    server = createServer((request, response) => {
      const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)
      if (pathname === '/') {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html)
        return
      }
      const file = normalize(join(VIEW_LIBRARIES, pathname.slice(VIEW_LIBRARIES_ROOT.length).replace(/@[^/]+/, '')))
      if (!pathname.startsWith(`${VIEW_LIBRARIES_ROOT}/`) || !file.startsWith(`${VIEW_LIBRARIES}/`)) {
        response.writeHead(404).end()
        return
      }
      readFile(file).then(
        (body) => response.writeHead(200, { 'content-type': 'text/javascript' }).end(body),
        () => response.writeHead(404).end(),
      )
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    browser = await chromium.launch({ executablePath: chromiumPath({ own: chromium.executablePath() }) })
    tab = await browser.newPage()
    await tab.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
  }, 60_000)

  afterAll(async () => {
    await browser?.close()
    server?.close()
  })

  it('draws its axis labels in the light theme first', async () => {
    const got = await eventually(() => axisColours(tab), same(expected('light')), 'light axis colours')
    expect(got).toEqual(expected('light'))
  }, 15_000)

  it('redraws its axis labels in the dark theme after a switch to Dark, without a reload', async () => {
    await tab.evaluate(() => document.documentElement.classList.add('dark'))
    const got = await eventually(() => axisColours(tab), same(expected('dark')), 'dark axis colours')
    expect(got).toEqual(expected('dark'))
  }, 15_000)

  it('redraws them in the light theme again after switching back', async () => {
    await tab.evaluate(() => document.documentElement.classList.remove('dark'))
    const got = await eventually(() => axisColours(tab), same(expected('light')), 'light axis colours after switching back')
    expect(got).toEqual(expected('light'))
  }, 15_000)
})
