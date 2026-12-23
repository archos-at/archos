export interface Thumbnail {
  url: string | null
  /** The server is still drawing it. */
  pending: boolean
}

const NO_THUMBNAIL: Thumbnail = { url: null, pending: false }

const thumbnailCache = new Map<string, { thumbnail: Promise<Thumbnail>; expiresAtMs?: number }>()

const EXPIRY_MARGIN_MS = 60_000

export function signedUrlExpiresAtMs(url: string): number | undefined {
  const exp = Number(new URL(url, 'http://relative.invalid').searchParams.get('exp'))
  return Number.isFinite(exp) && exp > 0 ? exp * 1000 : undefined
}

export const forgetThumbnail = (fileId: string): void => void thumbnailCache.delete(fileId)

export const resetThumbnailCache = (): void => {
  thumbnailCache.clear()
}

export function loadThumbnail(fileId: string, provisional = false): Promise<Thumbnail> {
  const existing = thumbnailCache.get(fileId)
  if (existing && !(existing.expiresAtMs !== undefined && Date.now() >= existing.expiresAtMs - EXPIRY_MARGIN_MS)) {
    return existing.thumbnail
  }
  const entry: { thumbnail: Promise<Thumbnail>; expiresAtMs?: number } = { thumbnail: Promise.resolve(NO_THUMBNAIL) }
  const promise = fetch(`/api/documents/${fileId}/thumbnail`)
    .then((r) => {
      if (!r.ok) {
        if (r.status === 404) return null
        throw new Error(`thumbnail ${r.status}`)
      }
      return r.json()
    })
    .then((data): Thumbnail => ({ url: typeof data?.url === 'string' ? data.url : null, pending: data?.pending === true }))
    .then((thumbnail) => {
      if (thumbnail.url === null && (provisional || thumbnail.pending)) thumbnailCache.delete(fileId)
      if (thumbnail.url) entry.expiresAtMs = signedUrlExpiresAtMs(thumbnail.url)
      return thumbnail
    })
  promise.catch(() => thumbnailCache.delete(fileId))
  entry.thumbnail = promise
  thumbnailCache.set(fileId, entry)
  return promise
}
