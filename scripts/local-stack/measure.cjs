'use strict'

const fs = require('node:fs')
const path = require('node:path')

const WORKSPACE = path.join(__dirname, '../../apps/workspace')

function load(name, candidates) {
  for (const candidate of candidates.filter(Boolean)) {
    try {
      return require(candidate)
    } catch {
      continue
    }
  }
  throw new Error(`no ${name} found; run task setup, or set PLAYWRIGHT_MODULE`)
}

const { chromium } = load('Playwright', [
  process.env.PLAYWRIGHT_MODULE,
  'playwright',
  path.join(WORKSPACE, 'node_modules/playwright-core'),
])
const AXE = fs.readFileSync(path.join(WORKSPACE, 'node_modules/axe-core/axe.min.js'), 'utf8')

const origin = process.env.LOCAL_STACK_UI_ORIGIN
const cookie = process.env.LOCAL_STACK_COOKIE
const project = process.env.LOCAL_STACK_MEASURE_PROJECT
const out = process.env.LOCAL_STACK_MEASURE_DIR
if (!origin || !cookie || !project || !out) throw new Error('run through `local-stack.sh measure`')

const BUDGET = { cls: 0.1, axe: 0, overflow: 0, errors: 0 }
const SLOWDOWN = 4
const SETTLE_MS = 8000
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
const VIEWPORTS = {
  desktop: { viewport: { width: 1440, height: 900 } },
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, userAgent: IPHONE },
}
const inProject = (rest) => `/app/projects/${project}${rest}`
const PAGES = process.argv.slice(2).length
  ? process.argv.slice(2)
  : [
      '/app/personal/chat',
      inProject('/chat'),
      inProject('/files'),
      inProject('/files/open-points'),
      inProject('/automation'),
      inProject('/settings'),
      inProject('/settings/members'),
      '/app/projects',
      '/app/personal-shelf',
      '/app/office-shelf',
      '/app/base-knowledge',
      '/app/inbox',
      '/app/profile',
    ]

function observe() {
  const nameOf = (node) => {
    const element = node?.nodeType === 1 ? node : node?.parentElement
    if (!element) return 'removed'
    const known = element.closest('[data-testid]')
    return known ? `[${known.dataset.testid}] ${element.tagName.toLowerCase()}` : element.tagName.toLowerCase()
  }
  const measured = { shifts: [], lcp: null }
  Object.defineProperty(window, '__measured', { value: measured })
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (entry.hadRecentInput) continue
      const moved = entry.sources.map((source) => ({
        element: nameOf(source.node),
        by: Math.round(source.currentRect.y - source.previousRect.y),
      }))
      measured.shifts.push({ at: Math.round(entry.startTime), value: entry.value, moved })
    }
  }).observe({ type: 'layout-shift', buffered: true })
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) measured.lcp = Math.round(entry.startTime)
  }).observe({ type: 'largest-contentful-paint', buffered: true })
}

async function measurePage(context, device, route) {
  const page = await context.newPage()
  const errors = new Set()
  page.on('pageerror', (error) => errors.add(error.message.slice(0, 160)))
  const devtools = await context.newCDPSession(page)
  await devtools.send('Emulation.setCPUThrottlingRate', { rate: SLOWDOWN })
  await page.goto(origin + route, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(SETTLE_MS)
  const measured = await page.evaluate(() => ({
    ...window.__measured,
    overflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
    at: window.location.pathname,
  }))
  await devtools.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  await page.evaluate(AXE)
  const { violations } = await page.evaluate(() =>
    window.axe.run(document, {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
      resultTypes: ['violations'],
    })
  )
  const serious = violations
    .filter(({ impact }) => impact === 'serious' || impact === 'critical')
    .map(({ id, nodes }) => ({ rule: id, count: nodes.length, first: nodes[0]?.target.join(' ') }))
  await page.screenshot({ path: path.join(out, `${device}${route.replace(/[^a-z0-9]+/gi, '_')}.png`) })
  await page.close()
  if (!measured.at.startsWith('/app')) throw new Error(`${route} left the app for ${measured.at}: is the session signed in?`)
  return {
    device,
    route: route.replace(project, ':id'),
    cls: Number(measured.shifts.reduce((sum, shift) => sum + shift.value, 0).toFixed(3)),
    lcp: measured.lcp,
    overflow: measured.overflow,
    axe: serious.length,
    errors: errors.size,
    details: { shifts: measured.shifts.filter((shift) => shift.value > 0.005), serious, errors: [...errors] },
  }
}

async function main() {
  fs.mkdirSync(out, { recursive: true })
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {})
  const results = []
  for (const [device, options] of Object.entries(VIEWPORTS)) {
    const context = await browser.newContext({ locale: 'de-AT', ...options })
    await context.addCookies([{ name: 'wos-session', value: cookie, url: origin, httpOnly: true, sameSite: 'Lax' }])
    await context.addInitScript(observe)
    for (const route of PAGES) results.push(await measurePage(context, device, route))
    await context.close()
  }
  await browser.close()
  fs.writeFileSync(path.join(out, 'measured.json'), JSON.stringify(results, null, 2))

  const over = results.filter((row) => Object.entries(BUDGET).some(([key, limit]) => row[key] > limit))
  console.table(results.map(({ details: _details, ...row }) => row))
  for (const { device, route, details } of over) console.log(`\nover budget: ${device} ${route}\n${JSON.stringify(details, null, 1)}`)
  console.log(`\n${results.length - over.length} of ${results.length} pages within budget; details and captures in ${out}`)
  process.exitCode = over.length > 0 ? 1 : 0
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
