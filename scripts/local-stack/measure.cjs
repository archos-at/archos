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
const emptyProject = process.env.LOCAL_STACK_MEASURE_EMPTY_PROJECT
const out = process.env.LOCAL_STACK_MEASURE_DIR
if (!origin || !cookie || !project || !emptyProject || !out) throw new Error('run through `local-stack.sh measure`')

const BUDGET = { cls: 0.1, axe: 0, overflow: 0, errors: 0 }
const SLOWDOWN = 4
const SETTLE_MS = 8000
const WALK_SETTLE_MS = 4000
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
const VIEWPORTS = {
  desktop: { viewport: { width: 1440, height: 900 } },
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, userAgent: IPHONE },
}
const inProject = (rest) => `/app/projects/${project}${rest}`
const inEmptyProject = (rest) => `/app/projects/${emptyProject}${rest}`
const PAGES = process.argv.slice(2).length
  ? process.argv.slice(2)
  : [
      '/app/personal/chat',
      inProject('/chat'),
      inProject('/chat?session=s_local_measure'),
      inProject('/files'),
      inProject('/files/mail'),
      inProject('/files/open-points'),
      inProject('/automation'),
      inProject('/settings'),
      inProject('/settings/members'),
      inEmptyProject('/files'),
      inEmptyProject('/files/mail'),
      inEmptyProject('/automation'),
      '/app/projects',
      '/app/personal-shelf',
      '/app/office-shelf',
      '/app/base-knowledge',
      '/app/inbox',
      '/app/profile',
    ]

const WALK = [
  inProject('/files'),
  inProject('/files/mail'),
  inProject('/files/open-points'),
  inProject('/automation'),
  inProject('/settings'),
  inProject('/settings/members'),
  '/app/office-shelf',
  '/app/base-knowledge',
]
const named = (route) => route.replace(project, ':id').replace(emptyProject, ':empty')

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
    missing: document.querySelector('meta[name="robots"][content="noindex"]') !== null,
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
  if (measured.missing) throw new Error(`${route} answered „not found“: does the office hold the feature flag it needs (LOCAL_STACK_MEASURE_FLAGS in defaults.sh)?`)
  return {
    device,
    route: named(route),
    cls: Number(measured.shifts.reduce((sum, shift) => sum + shift.value, 0).toFixed(3)),
    lcp: measured.lcp,
    overflow: measured.overflow,
    axe: serious.length,
    errors: errors.size,
    details: { shifts: measured.shifts.filter((shift) => shift.value > 0.005), serious, errors: [...errors] },
  }
}

async function measureWalk(context, device) {
  const page = await context.newPage()
  const errors = new Set()
  page.on('pageerror', (error) => errors.add(error.message.slice(0, 160)))
  const devtools = await context.newCDPSession(page)
  await page.goto(origin + WALK[0], { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(SETTLE_MS)
  await devtools.send('Emulation.setCPUThrottlingRate', { rate: SLOWDOWN })
  const rows = []
  for (const route of WALK.slice(1)) {
    const seen = await page.evaluate(() => window.__measured.shifts.length)
    await page.locator(`a[href="${route}"]:visible`).first().click()
    await page.waitForURL((url) => url.pathname.startsWith(route))
    await page.waitForTimeout(WALK_SETTLE_MS)
    const shifts = await page.evaluate((from) => window.__measured.shifts.slice(from), seen)
    rows.push({
      device,
      route: `click to ${named(route)}`,
      cls: Number(shifts.reduce((sum, shift) => sum + shift.value, 0).toFixed(3)),
      lcp: null,
      overflow: 0,
      axe: 0,
      errors: errors.size,
      details: { shifts: shifts.filter((shift) => shift.value > 0.005), serious: [], errors: [...errors] },
    })
  }
  await page.close()
  return rows
}

async function measureDevice(browser, device, options) {
  const context = await browser.newContext({ locale: 'de-AT', ...options })
  await context.addCookies([{ name: 'wos-session', value: cookie, url: origin, httpOnly: true, sameSite: 'Lax' }])
  await context.addInitScript(observe)
  const rows = []
  for (const route of PAGES) rows.push(await measurePage(context, device, route))
  if (process.argv.length === 2 && device === 'desktop') rows.push(...(await measureWalk(context, device)))
  await context.close()
  return rows
}

async function main() {
  fs.mkdirSync(out, { recursive: true })
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {})
  const measured = Object.entries(VIEWPORTS).map(([device, options]) => measureDevice(browser, device, options))
  const results = (await Promise.all(measured).finally(() => browser.close())).flat()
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
