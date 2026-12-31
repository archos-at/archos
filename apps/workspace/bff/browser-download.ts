/** The CAD program has no second tab for a file from another origin: there it is saved from the page itself. */
export function startBrowserDownload(url: string, filename?: string): void {
  if (typeof document === 'undefined' || url === '') return
  const anchor = document.createElement('a')
  anchor.href = url
  if (filename) anchor.download = filename
  anchor.rel = 'noopener'
  if (!('CadHost' in window)) anchor.target = '_blank'
  anchor.referrerPolicy = 'no-referrer'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
}

const BLOB_URL_LIFETIME_MS = 60_000

export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  window.setTimeout(() => URL.revokeObjectURL(url), BLOB_URL_LIFETIME_MS)
  startBrowserDownload(url, filename)
}

export function fileNameFromDisposition(header: string | null, fallback: string): string {
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header ?? '')?.[1]
  if (encoded) {
    try {
      return decodeURIComponent(encoded)
    } catch {
      // A malformed escape: the plain name below still names the file.
    }
  }
  return /filename="([^"]+)"/i.exec(header ?? '')?.[1] ?? fallback
}

export type FetchedDownload = { saved: true } | { saved: false; status: number | null; reason: string | null }

export async function downloadFetched(href: string, fallbackName: string, init?: RequestInit): Promise<FetchedDownload> {
  try {
    const response = await (init ? fetch(href, init) : fetch(href))
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { details?: { reason?: unknown } } | null
      const reason = body?.details?.reason
      return { saved: false, status: response.status, reason: typeof reason === 'string' ? reason : null }
    }
    saveBlob(await response.blob(), fileNameFromDisposition(response.headers.get('content-disposition'), fallbackName))
    return { saved: true }
  } catch {
    return { saved: false, status: null, reason: null }
  }
}
