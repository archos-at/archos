/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { isFramedRequest, refuseUnframedView, htmlViewResponse } from './respond'

const nonceOf = (res: Response): string | undefined =>
  /script-src 'nonce-([^']+)'/.exec(res.headers.get('content-security-policy') ?? '')?.[1]

describe('htmlViewResponse', () => {
  it.each(['agent', 'foreign'] as const)(
    'sends the %s view with the isolating headers',
    async (trust) => {
      const res = htmlViewResponse('<p>hi</p>', { trust, filename: 'Übersicht.html' })
      const policy = res.headers.get('content-security-policy') ?? ''

      expect(res.status).toBe(200)
      expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8')
      expect(res.headers.get('x-content-type-options')).toBe('nosniff')
      expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN')
      expect(res.headers.get('cache-control')).toBe('private, no-store')
      expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    expect(res.headers.get('x-dns-prefetch-control')).toBe('off')
    expect(policy).not.toContain('webrtc')
      expect(res.headers.get('content-disposition')).toMatch(/^inline;/)
      expect(policy.startsWith('sandbox allow-scripts')).toBe(true)
      expect(policy).not.toMatch(/allow-same-origin|allow-top-navigation|allow-popups/)
      expect(policy).toContain("connect-src 'none'")
      expect(policy).toContain("frame-ancestors 'self'")
      expect(await res.text()).toContain('<p>hi</p>')
    }
  )

  it('gives a foreign view a fresh nonce that its own tags carry, and no unsafe-inline scripts', async () => {
    const first = htmlViewResponse('<p>a</p>', { trust: 'foreign', filename: 'a.html' })
    const second = htmlViewResponse('<p>a</p>', { trust: 'foreign', filename: 'a.html' })
    const nonce = nonceOf(first)

    expect(nonce).toBeTruthy()
    expect(nonceOf(second)).not.toBe(nonce)
    expect(await first.text()).toContain(`<script nonce="${nonce}">`)
    expect(first.headers.get('content-security-policy')).not.toMatch(/script-src[^;]*unsafe-inline/)
  })

  it('lets an agent view run inline scripts and the libraries on our host without a nonce', async () => {
    const res = htmlViewResponse('<p>a</p>', { trust: 'agent', filename: 'a.html', etag: '"v1"' })
    expect(res.headers.get('content-security-policy')).toContain("script-src 'unsafe-inline' blob: 'self'")
    expect(nonceOf(res)).toBeUndefined()
    expect(res.headers.get('etag')).toBe('"v1"')
    expect(await res.text()).not.toContain('nonce=')
  })
})

describe('frame-only views', () => {
  const request = (headers: Record<string, string> = {}) => new Request('https://grid.test/api/x/view', { headers })

  it('accepts only a request the browser makes for an iframe', () => {
    expect(isFramedRequest(request({ 'Sec-Fetch-Dest': 'iframe' }))).toBe(true)
    for (const dest of ['document', 'empty', 'frame', 'embed', 'object', 'image']) {
      expect(isFramedRequest(request({ 'Sec-Fetch-Dest': dest }))).toBe(false)
    }
    expect(isFramedRequest(request())).toBe(false)
  })

  it('refuses everything else with 403 FRAME_ONLY', () => {
    expect(() => refuseUnframedView(request({ 'Sec-Fetch-Dest': 'iframe' }))).not.toThrow()
    expect(() => refuseUnframedView(request({ 'Sec-Fetch-Dest': 'document' }))).toThrow(
      expect.objectContaining({ status: 403, code: 'FRAME_ONLY' })
    )
    expect(() => refuseUnframedView(request())).toThrow(expect.objectContaining({ status: 403 }))
  })
})
