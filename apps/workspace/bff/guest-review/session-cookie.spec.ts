/**
 * @vitest-environment node
 */
import { createHmac } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/internal-auth', () => ({ isDevEnvironment: () => false }))

import { cookieIsSecure, guestCookieFrom, guestSessionCookie, readGuestSession, signGuestSession } from './session-cookie'

const SECRET = 'guest-session-spec-secret-0123456789'
const NOW = Date.parse('2026-12-04T10:00:00Z')
const claims = { organizationId: 'org_1', linkId: '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b', exp: NOW / 1000 + 3600 }

describe('the guest session cookie', () => {
  it('reads back what was signed', () => {
    expect(readGuestSession(signGuestSession(claims, SECRET), SECRET, NOW)).toEqual(claims)
  })

  it('is refused when signed with another secret, changed, expired or malformed', () => {
    const value = signGuestSession(claims, SECRET)
    const [version, payload, signature] = value.split('.')
    const forged = Buffer.from(JSON.stringify({ o: 'org_2', l: claims.linkId, e: claims.exp }), 'utf8').toString('base64url')
    expect(readGuestSession(value, `${SECRET}x`, NOW)).toBeNull()
    expect(readGuestSession(`${version}.${forged}.${signature}`, SECRET, NOW)).toBeNull()
    expect(readGuestSession(value, SECRET, claims.exp * 1000)).toBeNull()
    expect(readGuestSession(`v2.${payload}.${signature}`, SECRET, NOW)).toBeNull()
    expect(readGuestSession(`${value}.extra`, SECRET, NOW)).toBeNull()
    expect(readGuestSession('', SECRET, NOW)).toBeNull()
    expect(readGuestSession(null, SECRET, NOW)).toBeNull()
  })

  it('is refused when well signed but not the claims it should carry', () => {
    const payload = Buffer.from(JSON.stringify({ o: 'org_1', l: 'not-a-link', e: claims.exp }), 'utf8').toString('base64url')
    const signature = createHmac('sha256', SECRET).update(`guest-session:v1:${payload}`, 'utf8').digest('base64url')
    expect(readGuestSession(`v1.${payload}.${signature}`, SECRET, NOW)).toBeNull()
  })

  it('is HttpOnly, SameSite=Strict, Secure and reaches the guest API only', () => {
    const header = guestSessionCookie('v1.a.b', 3600, true)
    expect(header).toContain('HttpOnly')
    expect(header).toContain('SameSite=Strict')
    expect(header).toContain('Secure')
    expect(header).toContain('Path=/api/guest')
    expect(header).toContain('Max-Age=3600')
  })

  it('is found among other cookies', () => {
    const request = new Request('https://app.test/api/guest/review', { headers: { cookie: 'a=1; review_guest=v1.x.y; b=2' } })
    expect(guestCookieFrom(request)).toBe('v1.x.y')
    expect(guestCookieFrom(new Request('https://app.test/'))).toBeNull()
  })

  it('stays Secure outside a developer machine on plain http', () => {
    expect(cookieIsSecure(new Request('http://app.test/'), false)).toBe(true)
    expect(cookieIsSecure(new Request('https://app.test/'), true)).toBe(true)
    expect(cookieIsSecure(new Request('http://localhost:3000/'), true)).toBe(false)
  })
})
