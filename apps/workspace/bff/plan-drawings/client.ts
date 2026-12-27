import { json, request } from '@/lib/api/json-client'
import type { CopiedDrawings, CopyDrawingsRequest, DrawingsResponse, DrawingView, StoredElement } from './wire'

const drawingsPath = (documentId: string) => `/api/documents/${encodeURIComponent(documentId)}/drawings`

const answered = <T>(path: string, init: RequestInit): Promise<T> => request((url, options) => fetch(url, options), path, init, (body) => body as T)

/** Every drawing on one version (default the current one), all pages of the answer together. */
export async function readDrawings(documentId: string, versionId?: string, options: { signal?: AbortSignal } = {}): Promise<DrawingsResponse> {
  let whole: DrawingsResponse | null = null
  let cursor: string | null = null
  do {
    const params = new URLSearchParams({ ...(versionId && { versionId }), ...(cursor && { cursor }) })
    const next: DrawingsResponse = await answered(`${drawingsPath(documentId)}${params.size > 0 ? `?${params}` : ''}`, { method: 'GET', signal: options.signal })
    whole = whole ? { ...next, drawings: [...whole.drawings, ...next.drawings] } : next
    cursor = next.nextCursor
  } while (cursor !== null)
  return whole
}

export interface OwnDrawing {
  versionId: string
  page: number
  elements: readonly StoredElement[]
  replaces: readonly { id: string; revision: number }[]
}

export const saveDrawing = (documentId: string, body: OwnDrawing): Promise<{ drawing: DrawingView | null }> =>
  answered(drawingsPath(documentId), json('PUT', body))

export const copyDrawingsHere = (documentId: string, body: CopyDrawingsRequest): Promise<CopiedDrawings> =>
  answered(`${drawingsPath(documentId)}/copy`, json('POST', body))

export const deleteDrawing = (documentId: string, drawingId: string): Promise<{ deleted: true }> =>
  answered(`${drawingsPath(documentId)}/${encodeURIComponent(drawingId)}`, { method: 'DELETE' })
