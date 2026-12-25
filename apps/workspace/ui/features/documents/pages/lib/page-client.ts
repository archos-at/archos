import { z } from 'zod'
import { documentTitle } from '@/lib/documents/display-name'
import { versionContentUrl } from '@/lib/documents/revision-timeline'
import { UPLOAD_KEY_HEADER } from '@/lib/documents/upload-key'
import { citedSourcesSchema, type CitedSources } from '@/lib/pages/cited-sources-wire'
import {
  pageConflictSchema,
  pageSavedSchema,
  pageViewSchema,
  type ArrangePageRequest,
  type CreatePageRequest,
  type DecidePageEdit,
  type PageSaved,
  type PageView,
} from '@/lib/pages/page-wire'

export class PageRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
    readonly retryAfterSeconds: number | null = null
  ) {
    super(message)
    this.name = 'PageRequestError'
  }
}

export const retryAfterIn = ({ headers }: Response): number | null => {
  const seconds = Number(headers.get('Retry-After'))
  return seconds > 0 ? seconds : null
}

async function answered(path: string, init: RequestInit): Promise<Response> {
  const response = await fetch(path, init)
  if (response.ok) return response
  const { error, code, details } = ((await response.json().catch(() => null)) ?? {}) as { error?: string; code?: string; details?: unknown }
  throw new PageRequestError(response.status, code ?? 'UNKNOWN', error ?? `Request failed with ${response.status}`, details, retryAfterIn(response))
}

async function request<T>(path: string, init: RequestInit, parse: (body: unknown) => T): Promise<T> {
  const response = await answered(path, init)
  return parse(await response.json().catch(() => null))
}

const sending = (method: string, body: unknown, { headers, ...init }: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> } = {}): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body),
  ...init,
})

const viewIn = (body: unknown): PageView => pageViewSchema.parse((body as { page?: unknown }).page)
const savedIn = (body: unknown): PageSaved => pageSavedSchema.parse((body as { saved?: unknown }).saved)
const titleIn = (body: unknown): string => documentTitle(z.object({ filename: z.string(), displayName: z.string().nullable() }).parse(body))
const pagePath = (documentId: string): string => `/api/documents/${encodeURIComponent(documentId)}/page`

export const isRefusal = (error: unknown): boolean =>
  error instanceof PageRequestError && error.status >= 400 && error.status < 500 && ![401, 408, 429].includes(error.status)

/** A browser finishes 64 KiB of requests for a tab that is gone, all of them together. The rest is for whatever else is on its way. */
const KEEPALIVE_BYTES = 60 * 1_024
let bytesUnderway = 0

const bytesOf = (body: unknown): number => new TextEncoder().encode(JSON.stringify(body)).length
export const outlivesTab = (body: unknown): boolean => bytesUnderway + bytesOf(body) <= KEEPALIVE_BYTES

async function outliving<T>(path: string, method: string, body: unknown, parse: (body: unknown) => T): Promise<T> {
  const keepalive = outlivesTab(body)
  const bytes = keepalive ? bytesOf(body) : 0
  bytesUnderway += bytes
  try {
    return await request(path, sending(method, body, { keepalive }), parse)
  } finally {
    bytesUnderway -= bytes
  }
}

export const pageClient = {
  /** Sent again under the same `key`, it answers with the page the first sending made. */
  create: (page: CreatePageRequest, key?: string): Promise<PageView> =>
    request('/api/pages', sending('POST', page, key ? { headers: { [UPLOAD_KEY_HEADER]: key } } : {}), viewIn),
  read: (documentId: string, signal?: AbortSignal): Promise<PageView> => request(pagePath(documentId), { signal }, viewIn),
  save: (documentId: string, markdown: string, ifMatch: string, { leaving = false } = {}): Promise<PageSaved> =>
    leaving ? outliving(pagePath(documentId), 'PUT', { markdown, ifMatch }, savedIn) : request(pagePath(documentId), sending('PUT', { markdown, ifMatch }), savedIn),
  arrange: (documentId: string, arrangement: ArrangePageRequest): Promise<PageView> => request(`${pagePath(documentId)}/arrangement`, sending('PATCH', arrangement), viewIn),
  decide: (documentId: string, asked: DecidePageEdit): Promise<PageSaved> => request(`${pagePath(documentId)}/decision`, sending('POST', asked), savedIn),
  wordsOfVersion: async (documentId: string, versionId: string): Promise<string> => (await answered(versionContentUrl(documentId, versionId), {})).text(),
  sources: (documentId: string, signal?: AbortSignal): Promise<CitedSources> => request(`${pagePath(documentId)}/sources`, { signal }, (body) => citedSourcesSchema.parse(body)),
  duplicate: (documentId: string): Promise<PageView> => request(`${pagePath(documentId)}/duplicate`, { method: 'POST' }, viewIn),
  rename: (documentId: string, title: string): Promise<string> =>
    outliving(`/api/documents/${encodeURIComponent(documentId)}`, 'PATCH', { displayName: `${title}.md`, onConflict: 'keep_both' }, titleIn),
}

export function changedPageIn(error: unknown): { markdown: string; contentHash: string } | null {
  if (!(error instanceof PageRequestError) || error.status !== 409) return null
  const conflict = pageConflictSchema.safeParse(error.details)
  return conflict.success ? conflict.data : null
}
