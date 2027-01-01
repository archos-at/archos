#!/usr/bin/env node
/**
 * Every old address answers its route fate on the built server.
 *
 *   bun run build && bun run check:routes
 *
 * Serves `dist/` with the production server (`runtime/server.mjs`) on a free port and asks
 * it for every row of `redirects.mjs` (`ROUTE_FATES`), each with and without its trailing
 * slash, plus old aliases the rows do not spell out (`/de/...`, `/en/<German segment>/...`):
 *   - a 301 row must answer 301 with the row's target, and the target must answer 200
 *     (one hop: the target is a page, never another redirect) and may be indexed;
 *   - a Gone row must answer 410 with the not-found view's "no longer exists" heading;
 *   - a HEAD request answers the same status as the GET.
 * A target that other work adds (`PENDING_TARGETS`, empty now) is reported, not failed,
 * while it still answers 404. Fails on anything else.
 */
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { PENDING_TARGETS, ROUTE_FATES, fateOf } from '../redirects.mjs'
import { TOPICS, topicPath } from '../src/i18n/knowledge-paths.ts'

/** Aliases resolved by `fateOf` at request time, with the fate each must reach. */
const ALIAS_SAMPLES = [
  ['/de/kontakt/', '/kontakt/'],
  ['/de/datensicherheit/', '/datensicherheit/'],
  ['/de/blog/chatgpt-baurecht/', '/blog/chatgpt-baurecht/'],
  ['/de/glossar/ris/', '/glossar/ris/'],
  ['/en/glossar/ris/', '/en/glossary/ris/'],
  ['/en/baurecht/tirol/', '/en/building-law/tirol/'],
  ['/de/bildmaterial/alle.zip', 'gone'],
  ['/bildmaterial/feld.zip', 'gone'],
  ['/en/bildmaterial/', 'gone'],
]

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })
}

async function waitFor(url, attempts = 50) {
  for (let i = 0; i < attempts; i += 1) {
    try {
      if ((await fetch(url)).ok) return
    } catch {}
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`${url} did not answer`)
}

const port = await freePort()
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, [fileURLToPath(new URL('../runtime/server.mjs', import.meta.url))], {
  env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), PUBLIC_POSTHOG_HOST: '', PUBLIC_POSTHOG_PROJECT_TOKEN: '' },
  stdio: 'ignore',
})

const problems = []
const pending = new Set()
const answers = new Map()
let checked = 0

function isHidden(response, html) {
  return /noindex/.test(response.headers.get('x-robots-tag') ?? '') || /<meta name="robots" content="[^"]*noindex/.test(html)
}

async function answerOf(path) {
  if (!answers.has(path)) {
    const response = await fetch(`${base}${path}`, { redirect: 'manual' })
    answers.set(path, { status: response.status, hidden: isHidden(response, await response.text()) })
  }
  return answers.get(path)
}

async function expect(path, fate) {
  checked += 1
  const response = await fetch(`${base}${path}`, { redirect: 'manual' })
  const head = await fetch(`${base}${path}`, { method: 'HEAD', redirect: 'manual' })
  if (head.status !== response.status) problems.push(`${path}: HEAD ${head.status}, GET ${response.status}`)
  if (fate === 'gone') {
    const text = (await response.text()).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ')
    if (response.status !== 410) problems.push(`${path}: ${response.status}, expected 410`)
    else if (!/gibt es nicht mehr|no longer exists/.test(text)) problems.push(`${path}: 410 without the gone page`)
    return
  }
  const location = response.headers.get('location')
  const target = location && new URL(location, base).pathname
  if (response.status !== 301) return problems.push(`${path}: ${response.status}, expected 301 to ${fate}`)
  if (target !== fate) return problems.push(`${path}: 301 to ${target}, expected ${fate}`)
  const { status, hidden } = await answerOf(target)
  if (status === 200 && hidden) return problems.push(`${path}: target ${target} is noindex, so search engines drop the old address too`)
  if (status === 200) return
  if (status === 404 && PENDING_TARGETS.has(target)) return pending.add(target)
  problems.push(`${path}: target ${target} answers ${status}, expected 200 (one hop)`)
}

async function sitemapPaths() {
  const read = async (path) => {
    const response = await fetch(`${base}${path}`)
    if (!response.ok) throw new Error(`${path}: ${response.status}`)
    return [...(await response.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => new URL(match[1]).pathname)
  }
  const named = (await (await fetch(`${base}/robots.txt`)).text()).matchAll(/^Sitemap: (\S+)$/gm)
  const paths = []
  for (const [, address] of named) {
    for (const path of await read(new URL(address).pathname)) paths.push(...(path.endsWith('.xml') ? await read(path) : [path]))
  }
  return paths
}

const pages = new Map()
const footerPictures = new Set()
const LEAVES_FOR_THE_APP = new Set(['/sign-in'])

async function expectListable(path) {
  const response = await fetch(`${base}${path}`, { redirect: 'manual' })
  if (response.status !== 200) return problems.push(`${path}: in the sitemap and answers ${response.status}`)
  const html = await response.text()
  if (isHidden(response, html)) return problems.push(`${path}: in the sitemap and noindex`)
  const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1]
  if (!canonical || new URL(canonical).pathname !== path) problems.push(`${path}: in the sitemap, canonical address ${canonical}`)
  const headings = html.match(/<h1[\s>]/g)?.length ?? 0
  if (headings !== 1) problems.push(`${path}: ${headings} h1 headings, expected 1`)
  pages.set(path, {
    title: html.match(/<title>([^<]*)<\/title>/)?.[1],
    description: html.match(/<meta name="description" content="([^"]*)"/)?.[1],
    languages: new Map([...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)].map(([, language, href]) => [language, new URL(href).pathname])),
    markdown: html.match(/<link rel="alternate" type="text\/markdown" href="([^"]+)"/)?.[1],
    links: new Set([...html.matchAll(/<a\s[^>]*?href="([^"]+)"/g)].map(([, href]) => new URL(href.replaceAll('&amp;', '&'), base + path)).filter((url) => url.origin === base).map((url) => url.pathname)),
  })
}

function expectDistinct(field) {
  const first = new Map()
  for (const [path, page] of pages) {
    if (!page[field]) problems.push(`${path}: no ${field}`)
    else if (first.has(page[field])) problems.push(`${path}: the same ${field} as ${first.get(page[field])}`)
    else first.set(page[field], path)
  }
}

function expectLanguagePair(path, { languages }) {
  if (![...languages.values()].includes(path)) problems.push(`${path}: its language links leave the page itself out`)
  for (const [language, twin] of languages) {
    if (twin === path) continue
    if (!pages.has(twin)) problems.push(`${path}: names ${twin} as ${language}, which no sitemap lists`)
    else if (![...pages.get(twin).languages.values()].includes(path)) problems.push(`${path}: names ${twin} as ${language}, which does not name it back`)
  }
}

async function expectMarkdownTwin(path, { markdown }) {
  if (!markdown) return
  const response = await fetch(`${base}${new URL(markdown, base).pathname}`, { redirect: 'manual' })
  if (response.status !== 200) return problems.push(`${path}: its Markdown twin ${markdown} answers ${response.status}`)
  if (!/^text\/markdown/.test(response.headers.get('content-type') ?? '')) problems.push(`${markdown}: served as ${response.headers.get('content-type')}`)
  if (!/noindex/.test(response.headers.get('x-robots-tag') ?? '')) problems.push(`${markdown}: could be listed beside its page`)
}

async function expectCompressed() {
  const html = await (await fetch(`${base}/`)).text()
  const [stylesheet] = /\/_astro\/BaseLayout[^"]+\.css/.exec(html) ?? []
  const wanted = [['/', 'br'], [stylesheet, 'br'], ['/sitemap-0.xml', 'gzip'], ['/', null], ['/media/share-card.png', 'br', null]]
  for (const [path, accepted, expected = accepted] of wanted) {
    const response = await fetch(`${base}${path}`, { headers: { 'Accept-Encoding': accepted ?? 'identity' } })
    const sent = response.headers.get('content-encoding')
    await response.arrayBuffer()
    if (response.status !== 200 || sent !== expected) problems.push(`${path}: ${response.status} with Content-Encoding ${sent} for a client that takes ${accepted}, expected ${expected}`)
  }
}

async function expectPartUncompressed() {
  const response = await fetch(`${base}/vergleich.csv`, { headers: { 'Accept-Encoding': 'gzip', Range: 'bytes=100-' } })
  await response.arrayBuffer()
  const sent = response.headers.get('content-encoding')
  if (response.status !== 206 || sent) problems.push(`/vergleich.csv from byte 100: ${response.status} with Content-Encoding ${sent}, expected 206 uncompressed, or a resumed download is damaged`)
}

async function expectPicturesFromTheBuild() {
  for (const path of new Set(['/', '/en/', '/blog/', '/en/blog/', '/keine-seite/', '/en/no-page/', ...pages.keys()])) {
    const html = await (await fetch(`${base}${path}`)).text()
    if (html.includes('/_image')) problems.push(`${path}: a picture is resized on request (/_image), which fills the pod's memory; make its sizes in the build, as src/lib/footer-viaduct.ts does`)
    for (const [address] of html.matchAll(/\/media\/footer-viaduct\/[^\s",]+/g)) footerPictures.add(address)
  }
  const [master] = /\/_astro\/[^\s"]+\.webp/.exec(await (await fetch(`${base}/`)).text()) ?? []
  const { status } = await fetch(`${base}/_image?href=${encodeURIComponent(master)}&w=640&h=480&f=webp`)
  if (status !== 404) problems.push(`/_image answers ${status}, expected 404: anyone can have the server resize pictures until its memory is full`)
  if (footerPictures.size === 0) problems.push('no page has the footer picture')
  for (const address of footerPictures) {
    const response = await fetch(`${base}${address}`, { method: 'HEAD' })
    if (response.status !== 200 || response.headers.get('content-type') !== 'image/webp') problems.push(`${address}: ${response.status} ${response.headers.get('content-type')}, expected a WebP`)
  }
}

async function expectLinksReach() {
  const sources = new Map()
  for (const [path, { links }] of pages) for (const link of links) if (!LEAVES_FOR_THE_APP.has(link)) sources.set(link, sources.get(link) ?? path)
  await Promise.all([...sources].map(async ([link, path]) => {
    const { status } = await answerOf(link)
    if (status !== 200) problems.push(`${path}: links to ${link}, which answers ${status}`)
  }))
}

async function expectSearchable(paths) {
  await Promise.all(paths.map(expectListable))
  expectDistinct('title')
  expectDistinct('description')
  for (const [path, page] of pages) expectLanguagePair(path, page)
  await Promise.all([...pages].map(([path, page]) => expectMarkdownTwin(path, page)))
  await expectLinksReach()
  for (const topic of TOPICS) for (const locale of ['de', 'en']) if (!paths.includes(topicPath(topic, locale))) problems.push(`${topicPath(topic, locale)}: in no sitemap`)
}

async function expectMoved(listedPaths) {
  const response = await fetch(`${base}/sitemap-moved.xml`)
  const addresses = [...(await response.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => new URL(match[1]))
  if (addresses.length === 0) problems.push(`/sitemap-moved.xml: ${response.status}, names no address`)
  for (const { pathname } of addresses) {
    const answer = await fetch(`${base}${pathname}`, { redirect: 'manual' })
    const target = answer.status === 301 ? new URL(answer.headers.get('location'), base).pathname : pathname
    if (![200, 301].includes(answer.status) || !listedPaths.includes(target)) problems.push(`/sitemap-moved.xml: ${pathname} answers ${answer.status} and leads to ${target}, which no sitemap lists`)
  }
  return addresses.length
}

let listed = 0
let moved = 0

try {
  await waitFor(`${base}/healthz`)
  for (const [from, to] of ROUTE_FATES) {
    await expect(from, to)
    await expect(`${from}/`, to)
  }
  for (const [path, fate] of ALIAS_SAMPLES) {
    const expected = fateOf(path)
    const want = fate === 'gone' ? { status: 410 } : { status: 301, location: fate }
    if (JSON.stringify(expected) !== JSON.stringify(want)) problems.push(`fateOf(${path}) is ${JSON.stringify(expected)}, expected ${JSON.stringify(want)}`)
    await expect(path, fate)
  }
  const paths = await sitemapPaths()
  listed = paths.length
  await expectSearchable(paths)
  moved = await expectMoved(paths)
  await expectCompressed()
  await expectPartUncompressed()
  await expectPicturesFromTheBuild()
  if (listed === 0) problems.push('the sitemaps name no page')
} finally {
  server.kill()
}

for (const target of pending) console.warn(`pending: ${target} answers 404 until the work that adds it is merged`)
if (problems.length > 0) {
  console.error(`route fates: ${problems.length} problem(s) of ${checked + listed} requests`)
  for (const p of problems) console.error(`  ${p}`)
  process.exit(1)
}
console.log(`route fates hold: ${checked} old addresses answer 301 in one hop to a page, or 410; all ${listed} addresses in the sitemaps may be listed; ${moved} moved addresses lead to one of them`)
