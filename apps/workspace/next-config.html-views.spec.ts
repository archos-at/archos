/**
 * @vitest-environment node
 */
import { getRewrittenUrl, unstable_getResponseFromNextConfig as responseOf } from 'next/experimental/testing/server'
import { describe, expect, it } from 'vitest'
import { VIEW_FONTS, viewLibraryUrl } from '@/lib/html-views/libraries'
import { APP_PAGE_POLICY, HTML_VIEW_ROUTES, VIEW_LIBRARIES_ROUTE } from '@/lib/html-views/routes'
import { nextConfig } from './next.config'

type Rule = { source: string; headers: { key: string; value: string }[] }

const rules = async (): Promise<Rule[]> => (await nextConfig.headers?.()) as Rule[]

const toPattern = (source: string): RegExp => {
  const inner = /^\/:path\((.*)\)$/.exec(source)?.[1]
  if (!inner) throw new Error(`not the catch-all: ${source}`)
  return new RegExp(`^/(?:${inner})$`)
}

describe('page CSP for the app, so a view cannot be framed from outside', () => {
  it('limits frames in app pages to this origin and blobs', async () => {
    expect(APP_PAGE_POLICY).toBe("frame-src 'self' blob:")
    const rule = (await rules()).find((r) => r.headers.some((h) => h.value === APP_PAGE_POLICY))
    expect(rule?.headers).toEqual([{ key: 'Content-Security-Policy', value: APP_PAGE_POLICY }])
  })

  it('matches app pages but neither api routes, assets nor the dev frame', async () => {
    const rule = (await rules()).find((r) => r.headers.some((h) => h.value === APP_PAGE_POLICY))!
    const matches = toPattern(rule.source)

    for (const page of ['/app/chat', '/app/projects/p-1', '/', '/dev/html-views']) expect(matches.test(page)).toBe(true)
    for (const other of [
      '/api/conversations/c/draft/view',
      '/api/documents/d/view',
      '/_next/static/a.js',
      '/dev/html-views/frame',
      viewLibraryUrl('chart.js', 'chart.umd.min.js'),
    ]) {
      expect(matches.test(other)).toBe(false)
    }
  })

  it('never gives a view route the page policy, so its own response CSP stands', async () => {
    const withPolicy = (await rules()).filter((r) => r.headers.some((h) => h.value === APP_PAGE_POLICY))
    expect(withPolicy).toHaveLength(1)
    const viewRules = (await rules()).filter((r) => (HTML_VIEW_ROUTES as readonly string[]).includes(r.source))
    expect(viewRules).toHaveLength(HTML_VIEW_ROUTES.length)
    for (const rule of viewRules) expect(rule.headers.map((h) => h.key)).not.toContain('Content-Security-Policy')
  })
})

describe('the view libraries, which a sandboxed view loads from our host', () => {
  it('serves them to an opaque-origin frame as cacheable cross-origin scripts', async () => {
    const rule = (await rules()).find((r) => r.source === VIEW_LIBRARIES_ROUTE)
    expect(rule?.headers).toEqual([
      { key: 'Access-Control-Allow-Origin', value: '*' },
      { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
      { key: 'Cross-Origin-Resource-Policy', value: 'cross-origin' },
    ])
  })

  it.each([
    [viewLibraryUrl('three', 'addons/controls/OrbitControls.js'), '/view-libs/three/addons/controls/OrbitControls.js'],
    ['/view-libs/chart.js@4.0.1/chart.umd.min.js', '/view-libs/chart.js/chart.umd.min.js'],
  ])('answers %s from the staged file, whatever version a saved view names', async (asked, staged) => {
    const response = await responseOf({ url: `https://office.test${asked}`, nextConfig })
    expect(new URL(getRewrittenUrl(response)!).pathname).toBe(staged)
  })

  it('leaves a font at its own path', async () => {
    const response = await responseOf({ url: `https://office.test${VIEW_FONTS[0]!.url}`, nextConfig })
    expect(getRewrittenUrl(response)).toBeNull()
  })

  it('covers every library file', () => {
    const route = new RegExp(`^${VIEW_LIBRARIES_ROUTE.replace(':path*', '.+')}$`)
    expect(route.test(viewLibraryUrl('three', 'addons/controls/OrbitControls.js'))).toBe(true)
    for (const font of VIEW_FONTS) expect(route.test(font.url), font.family).toBe(true)
  })
})
