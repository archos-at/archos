import { createHmac, timingSafeEqual } from 'node:crypto'
import { type SigningKey, type SigningKeys, signingKeysFor } from '@/lib/signing-keys'

export type DocumentImageVariant = 'original' | 'thumb'

const SIGNATURE_DOMAIN = 'grid:document-image:v2'

export const IMAGE_URL_WINDOW_SECONDS = 300

export const DOCUMENT_IMAGE_CACHE_CONTROL = `private, max-age=${IMAGE_URL_WINDOW_SECONDS}`

function signingKeys(): SigningKeys | null {
  const keys = signingKeysFor('document-image')
  if (!keys) warnDisabledOnce()
  return keys
}

let disabledWarningLogged = false
function warnDisabledOnce(): void {
  if (disabledWarningLogged) return
  disabledWarningLogged = true
  console.error(
    '[signed-image-url] Document image optimization is DISABLED: this deployment has no usable signing key ' +
      '(the well-known dev INTERNAL_API_TOKEN is refused where APP_ENV is "production", as on every deployed stack). ' +
      `Document thumbnails are not shown, and an image preview uses the file service's link, which next/image does not resize.`,
  )
}

export function resetSigningWarning(): void {
  disabledWarningLogged = false
}

export interface DocumentImageClaims {
  organizationId: string
  userId: string
  documentId: string
  variant: DocumentImageVariant
  exp: number
}

function signature(claims: DocumentImageClaims, key: SigningKey): string {
  const message = [
    SIGNATURE_DOMAIN,
    claims.organizationId,
    claims.userId,
    claims.documentId,
    claims.variant,
    String(claims.exp),
  ].join(':')
  return createHmac('sha256', key.secret).update(message, 'utf8').digest('hex')
}

export function imageUrlExpiry(nowMs: number = Date.now()): number {
  const nowSeconds = Math.floor(nowMs / 1000)
  return (Math.floor(nowSeconds / IMAGE_URL_WINDOW_SECONDS) + 2) * IMAGE_URL_WINDOW_SECONDS
}

export interface DocumentImageUrlOptions {
  nowMs?: number
}

export function buildDocumentImageUrl(
  organizationId: string,
  userId: string,
  documentId: string,
  variant: DocumentImageVariant,
  { nowMs = Date.now() }: DocumentImageUrlOptions = {},
): string | null {
  const key = signingKeys()?.current
  if (!key) return null

  const claims: DocumentImageClaims = {
    organizationId,
    userId,
    documentId,
    variant,
    exp: imageUrlExpiry(nowMs),
  }
  const query = new URLSearchParams({
    org: organizationId,
    u: userId,
    v: variant,
    exp: String(claims.exp),
    ...(key.id === null ? {} : { k: key.id }),
    sig: signature(claims, key),
  })
  return `/api/documents/${encodeURIComponent(documentId)}/image?${query.toString()}`
}

export type ImageUrlRejection = 'disabled' | 'malformed' | 'expired' | 'bad-signature'

export type ImageUrlVerification =
  | { ok: true; claims: DocumentImageClaims }
  | { ok: false; reason: ImageUrlRejection }

export function verifyDocumentImageUrl(
  documentId: string,
  params: URLSearchParams,
  nowMs: number = Date.now(),
): ImageUrlVerification {
  const keys = signingKeys()
  if (!keys) return { ok: false, reason: 'disabled' }

  const organizationId = params.get('org')
  const userId = params.get('u')
  const variant = params.get('v')
  const exp = Number(params.get('exp'))
  const provided = params.get('sig')

  if (!organizationId || !userId || !provided) return { ok: false, reason: 'malformed' }
  if (variant !== 'original' && variant !== 'thumb') return { ok: false, reason: 'malformed' }
  if (!Number.isSafeInteger(exp) || exp <= 0) return { ok: false, reason: 'malformed' }

  if (exp * 1000 <= nowMs) return { ok: false, reason: 'expired' }

  const claims: DocumentImageClaims = { organizationId, userId, documentId, variant, exp }
  const key = keys.find(params.get('k'))
  if (!key) return { ok: false, reason: 'bad-signature' }
  const expected = signature(claims, key)

  const a = Buffer.from(provided, 'utf8')
  const b = Buffer.from(expected, 'utf8')
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, reason: 'bad-signature' }
  }
  return { ok: true, claims }
}
