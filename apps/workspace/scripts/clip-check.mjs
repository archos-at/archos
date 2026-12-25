#!/usr/bin/env node
/**
 * Nothing cut off: walks the states of a preview route at five widths and flags
 *
 *   cut-text            text cut by its box (ellipsis, a clamp, overflow hidden) whose whole text is not reachable as
 *                       a title or an accessible name on it or an ancestor;
 *   h-scroll            a box that scrolls sideways, hiding what is past its edge;
 *   off-screen          a button, link or field past the viewport's side;
 *   clipped-edge/-shadow  a sheet's ring (`0 0 0 1px`) or drop shadow cut by a clipping ancestor with no fill of its own;
 *   edge-painted-over   a band with a fill of its own (a sticky row) painted over a sheet's edge;
 *   escaped-absolute    an absolutely placed element (screen-reader text) that leaves its scroll box, because the box is
 *                       not `relative`, and stretches a scroll box further out.
 *
 *   node scripts/clip-check.mjs                         Dateien's real-project states, the reasoning graph (`/dev/look`), a document cited fourteen times and the model stage
 *   node scripts/clip-check.mjs '/dev/x?a=1' '/dev/y'   the routes named
 *   node scripts/clip-check.mjs --base=http://localhost:3420   a dev server on another port (default 3311, `task local:previews`)
 *   node scripts/clip-check.mjs --chrome=/path/to/chrome       a Chrome or Chromium binary (default: CHROMIUM_PATH, Playwright's own, the shipped one)
 *
 * Exits 1 on any finding. Written for Dateien's round 6 (2026-11-10), whose previews looked right while dev cut the
 * findings box's lower edge under the path row and wrapped „Zurück zu / Index C“ inside its press.
 */
import { launchChromium } from './capture-browser.mjs'
import { clipFindings } from './clip-findings.mjs'

const args = process.argv.slice(2)
const BASE = args.find((arg) => arg.startsWith('--base='))?.slice('--base='.length) ?? 'http://localhost:3311'
const FILES = '/dev/files-page?project=real&rail=1'
const STATES = ['', '&brief=open', '&view=list', '&folders=many', '&upload=1', '&q=Bericht', '&folder=r-abgabe', '&folder=r-abgabe-long',
  '&folder=r-deep-5', '&folder=r-test', '&folder=r-grund', '&folder=r-berichte', '&folder=r-berichte&view=list',
  '&folder=r-berichte&picking=1', '&folder=r-archiv&view=list'].map((state) => `${FILES}${state}`).concat(['/dev/look', '/dev/model-marks', '/dev/derivation?variant=often-cited'])
  .flatMap((route) => [route, `${route}${route.includes('?') ? '&' : '?'}lang=en`])
const WIDTHS = [[1700, 800], [1440, 900], [1024, 768], [768, 1024], [390, 844]]

const named = args.filter((arg) => !arg.startsWith('--'))
const routes = named.length > 0 ? named : STATES
const chrome = args.find((arg) => arg.startsWith('--chrome='))?.slice('--chrome='.length)
const browser = await launchChromium({ executablePath: chrome })
let total = 0
for (const [width, height] of WIDTHS) {
  const phone = width < 768
  const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone })
  const page = await context.newPage()
  for (const route of routes) {
    await page.goto(`${BASE}${route}`, { waitUntil: 'networkidle', timeout: 180_000 })
    await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' })
    await page.waitForTimeout(500)
    const findings = await page.evaluate(clipFindings)
    total += findings.length
    for (const finding of findings) console.log(`${width}px ${route}  ${finding.kind}  ${finding.el}${finding.by ? `  by ${finding.by}` : ''}`)
  }
  await context.close()
}
await browser.close()
console.log(total === 0 ? 'Nothing cut off.' : `${total} finding(s).`)
process.exit(total === 0 ? 0 : 1)
