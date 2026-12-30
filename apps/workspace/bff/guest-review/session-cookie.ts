import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { isDevEnvironment } from '@/lib/internal-auth'
import type { SigningKey, SigningKeys } from '@/lib/signing-keys'

export const GUEST_COOKIE = 'review_guest'
export const GUEST_COOKIE_PATH = '/api/guest'
export const GUEST_SESSION_SECONDS = 12 * 60 * 60

const SIGNATURE_DOMAIN = 'guest-session:v1'
const SHARED_TOKEN_VERSION = 'v1'
const KEY_ID_VERSION = 'v2'

export interface GuestSessionClaims {
  organizationId: string
  linkId: string
  exp: number
}

const claimsSchema = z
  .object({ o: z.string().min(1).max(128), l: z.guid(), e: z.number().int().positive() })
  .strict()

function signature(payload: string, key: SigningKey): Buffer {
  return createHmac('sha256', key.secret).update(`${SIGNATURE_DOMAIN}:${payload}`, 'utf8').digest()
}

export function signGuestSession(claims: GuestSessionClaims, key: SigningKey): string {
  const payload = Buffer.from(JSON.stringify({ o: claims.organizationId, l: claims.linkId, e: claims.exp }), 'utf8').toString(
    'base64url'
  )
  const head = key.id === null ? SHARED_TOKEN_VERSION : `${KEY_ID_VERSION}.${key.id}`
  return `${head}.${payload}.${signature(payload, key).toString('base64url')}`
}

function signedParts(value: string): { keyId: string | null; payload: string; signed: string } | null {
  const [version, ...parts] = value.split('.')
  const keyId = version === KEY_ID_VERSION ? parts.shift() : version === SHARED_TOKEN_VERSION ? null : undefined
  const [payload, signed, ...rest] = parts
  if (keyId === undefined || !payload || !signed || rest.length > 0) return null
  return { keyId, payload, signed }
}

export function readGuestSession(value: string | null | undefined, keys: SigningKeys, nowMs: number = Date.now()): GuestSessionClaims | null {
  if (!value || value.length > 1024) return null
  const parts = signedParts(value)
  const key = parts && keys.find(parts.keyId)
  if (!key) return null
  const { payload, signed } = parts
  const expected = signature(payload, key)
  const presented = Buffer.from(signed, 'base64url')
  if (presented.length !== expected.length || !timingSafeEqual(presented, expected)) return null
  let raw: unknown
  try {
    raw = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
  } catch {
    return null
  }
  const parsed = claimsSchema.safeParse(raw)
  if (!parsed.success || parsed.data.e * 1000 <= nowMs) return null
  return { organizationId: parsed.data.o, linkId: parsed.data.l, exp: parsed.data.e }
}

export function guestSessionCookie(value: string, maxAgeSeconds: number, secure: boolean): string {
  const parts = [
    `${GUEST_COOKIE}=${value}`,
    `Path=${GUEST_COOKIE_PATH}`,
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
    'HttpOnly',
    'SameSite=Strict',
  ]
  if (secure) parts.push('Secure')
  return parts.join('; ')
}

export function clearedGuestSessionCookie(secure: boolean): string {
  return guestSessionCookie('', 0, secure)
}

export function guestCookieFrom(request: Request): string | null {
  const header = request.headers.get('cookie')
  if (!header) return null
  for (const part of header.split(';')) {
    const [name, ...value] = part.trim().split('=')
    if (name === GUEST_COOKIE) return value.join('=')
  }
  return null
}

/** Secure everywhere but plain http on a developer's machine, where a Secure cookie would never come back. */
export function cookieIsSecure(request: Request, dev: boolean = isDevEnvironment()): boolean {
  return !(dev && new URL(request.url).protocol === 'http:')
}
