import 'server-only'
import { createHash } from 'node:crypto'
import { fileTypeFromBuffer } from 'file-type'
import { getDomain } from 'tldts'
import type { Outbound } from './outbound'

export const MAX_ICON_BYTES = 256 * 1024
const MAX_PAGE_BYTES = 1024 * 1024
const MAX_DRAWN_ON_A_PAGE = 2
const MAX_NAMED = 2
const FIND_WITHIN_MS = 6_000
const SVG = 'image/svg+xml'
const PICTURES: ReadonlySet<string> = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif', 'image/x-icon'])

/** What an MCP server says about itself when it is connected to. */
export interface ServerIdentity {
  readonly icons?: readonly { src: string; sizes?: string[]; theme?: string }[]
  readonly websiteUrl?: string
}

const PICTURE_FRESH_MS = 30 * 24 * 60 * 60 * 1000
const MAYBE_ONLY_DOWN_MS = 60 * 60 * 1000

export const iconIsFresh = (lookedAt: Date | null, wasFound: boolean): boolean =>
  lookedAt !== null && Date.now() - lookedAt.getTime() < (wasFound ? PICTURE_FRESH_MS : MAYBE_ONLY_DOWN_MS)

export interface ConnectorIcon {
  readonly type: string
  readonly image: Uint8Array
  readonly version: string
  readonly namedByServer: boolean
}

interface Candidate {
  readonly src: string
  readonly width: number
}

const SCALABLE = 1_000
const HOME_SCREEN_WIDTH = 180

function widthOf(sizes: readonly string[], fallback: number): number {
  if (sizes.includes('any')) return SCALABLE
  return Math.max(fallback, ...sizes.map((size) => Number.parseInt(size, 10)).filter(Number.isFinite))
}

const largestFirst = (candidates: Candidate[]): string[] => candidates.toSorted((a, b) => b.width - a.width).map(({ src }) => src)

const namedIcons = ({ icons = [] }: ServerIdentity): string[] =>
  largestFirst(icons.filter((icon) => icon.theme !== 'dark').map(({ src, sizes = [] }) => ({ src, width: widthOf(sizes, 0) })))

const ATTRIBUTE = /\s([^\s=<>"'/]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g

const attributesOf = (tag: string): ReadonlyMap<string, string> =>
  new Map(
    [...tag.matchAll(ATTRIBUTE)]
      .toReversed()
      .map(([, name, double, single, bare]) => [name.toLowerCase(), (double ?? single ?? bare ?? '').replaceAll('&amp;', '&')])
  )

export function iconsOfPage(html: string, page: string): string[] {
  const candidates = [...html.matchAll(/<link\s[^<>]*>/gi)].flatMap(([tag]): Candidate[] => {
    const attributes = attributesOf(tag)
    const rel = (attributes.get('rel') ?? '').toLowerCase().split(/\s+/)
    const href = attributes.get('href')
    const forHomeScreen = rel.includes('apple-touch-icon')
    if (!href || !(forHomeScreen || rel.includes('icon')) || /dark/i.test(attributes.get('media') ?? '')) return []
    if (!URL.canParse(href, page)) return []
    const sizes = (attributes.get('sizes') ?? '').toLowerCase().split(/\s+/)
    const drawn = attributes.get('type') === SVG || /\.svg(?:$|\?)/i.test(href)
    return [{ src: new URL(href, page).href, width: drawn ? SCALABLE : widthOf(sizes, forHomeScreen ? HOME_SCREEN_WIDTH : 0) }]
  })
  return largestFirst(candidates)
}

async function readJustPast(max: number, response: Response): Promise<Uint8Array> {
  const parts: Uint8Array[] = []
  let size = 0
  for await (const part of response.body ?? []) {
    size += part.byteLength
    parts.push(part)
    if (size > max) break
  }
  return Buffer.concat(parts)
}

const BEFORE_SVG = [
  { opens: '<!--', closes: '-->' },
  { opens: '<?xml', closes: '>' },
  { opens: '<!DOCTYPE svg', closes: '>' },
] as const

function isSvg(image: Uint8Array): boolean {
  const text = new TextDecoder().decode(image)
  for (let at = 0; ; ) {
    while (/\s/.test(text.charAt(at))) at += 1
    const skipped = BEFORE_SVG.find(({ opens }) => text.startsWith(opens, at))
    if (!skipped) return /^<svg[\s>]/.test(text.slice(at, at + 5))
    const end = text.indexOf(skipped.closes, at)
    if (end < 0) return false
    at = end + skipped.closes.length
  }
}

async function pictureType(image: Uint8Array): Promise<string | null> {
  const found = (await fileTypeFromBuffer(image))?.mime
  if (found && PICTURES.has(found)) return found
  return isSvg(image) ? SVG : null
}

const inlined = (src: string): Uint8Array | null => {
  const found = /^data:image\/[\w.+-]+((?:;[\w=.+-]+)*),([\s\S]*)$/i.exec(src)
  if (!found || src.length > MAX_ICON_BYTES * 2) return null
  return found[1].endsWith(';base64') ? Buffer.from(found[2], 'base64') : Buffer.from(decodeURIComponent(found[2]))
}

/** Pages a service's picture is looked for on, the nearest to the server's address first. */
function sitesOf(serverUrl: string, { websiteUrl }: ServerIdentity): string[] {
  const { hostname, origin } = new URL(serverUrl)
  const domain = getDomain(hostname, { allowPrivateDomains: true })
  const website = websiteUrl && URL.canParse(websiteUrl) ? [new URL(websiteUrl).href] : []
  return [...new Set([...website, `${origin}/`, ...(domain ? [`https://${domain}/`] : [])])]
}

/** The picture a service gives itself: the one its server names, else the one of its website. Null where there is none. */
export async function findIcon(serverUrl: string, server: ServerIdentity, outbound: Outbound): Promise<ConnectorIcon | null> {
  const signal = AbortSignal.timeout(FIND_WITHIN_MS)

  async function pictureAt(src: string, namedByServer: boolean): Promise<ConnectorIcon | null> {
    try {
      let image = inlined(src)
      if (!image) {
        const response = await outbound.fetch(src, { signal, headers: { accept: 'image/*' } })
        image = response.ok ? await readJustPast(MAX_ICON_BYTES, response) : null
      }
      const type = image && image.byteLength <= MAX_ICON_BYTES ? await pictureType(image) : null
      if (!image || !type) return null
      return { type, image, namedByServer, version: createHash('sha256').update(image).digest('hex').slice(0, 16) }
    } catch {
      return null
    }
  }

  async function iconsOf(page: string): Promise<string[]> {
    try {
      const response = await outbound.fetch(page, { signal, headers: { accept: 'text/html' } })
      const html = response.ok && response.headers.get('content-type')?.includes('html') ? await readJustPast(MAX_PAGE_BYTES, response) : null
      return html ? iconsOfPage(Buffer.from(html).toString('utf8'), response.url || page).slice(0, MAX_DRAWN_ON_A_PAGE) : []
    } catch {
      return []
    }
  }

  for (const src of namedIcons(server).slice(0, MAX_NAMED)) {
    const found = await pictureAt(src, true)
    if (found) return found
  }
  const sites = sitesOf(serverUrl, server)
  const drawnOnPages = await Promise.all(sites.map(iconsOf))
  for (const src of sites.flatMap((site, at) => [...(drawnOnPages[at] ?? []), new URL('/favicon.ico', site).href])) {
    const found = await pictureAt(src, false)
    if (found) return found
  }
  return null
}
