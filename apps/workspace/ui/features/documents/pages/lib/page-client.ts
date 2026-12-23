import { z } from 'zod'
import { documentTitle } from '@/lib/documents/display-name'
import {
  pageConflictSchema,
  pageSavedSchema,
  pageViewSchema,
  type ArrangePageRequest,
  type CreatePageRequest,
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

async function request<T>(path: string, init: RequestInit, parse: (body: unknown) => T): Promise<T> {
  const response = await fetch(path, init)
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const { error, code, details } = (body ?? {}) as { error?: string; code?: string; details?: unknown }
    throw new PageRequestError(response.status, code ?? 'UNKNOWN', error ?? `Request failed with ${response.status}`, details, retryAfterIn(response))
  }
  return parse(body)
}

const sending = (method: string, body: unknown, init: RequestInit = {}): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
  ...init,
})

const viewIn = (body: unknown): PageView => pageViewSchema.parse((body as { page?: unknown }).page)
const savedIn = (body: unknown): PageSaved => pageSavedSchema.parse((body as { saved?: unknown }).saved)
const titleIn = (body: unknown): string => documentTitle(z.object({ filename: z.string(), displayName: z.string().nullable() }).parse(body))
const pagePath = (documentId: string): string => `/api/documents/${encodeURIComponent(documentId)}/page`

const KEEPALIVE_BYTES = 60_000

export const pageClient = {
  create: (page: CreatePageRequest): Promise<PageView> => request('/api/pages', sending('POST', page), viewIn),
  read: (documentId: string, signal?: AbortSignal): Promise<PageView> => request(pagePath(documentId), { signal }, viewIn),
  save: (documentId: string, markdown: string, ifMatch: string, { leaving = false } = {}): Promise<PageSaved> =>
    request(pagePath(documentId), sending('PUT', { markdown, ifMatch }, { keepalive: leaving && markdown.length < KEEPALIVE_BYTES }), savedIn),
  arrange: (documentId: string, arrangement: ArrangePageRequest): Promise<PageView> => request(`${pagePath(documentId)}/arrangement`, sending('PATCH', arrangement), viewIn),
  decide: (documentId: string, keep: boolean, ifMatch: string): Promise<PageSaved> =>
    request(`${pagePath(documentId)}/decision`, sending('POST', { keep, ifMatch }), savedIn),
  duplicate: (documentId: string): Promise<PageView> => request(`${pagePath(documentId)}/duplicate`, { method: 'POST' }, viewIn),
  rename: (documentId: string, title: string): Promise<string> =>
    request(`/api/documents/${encodeURIComponent(documentId)}`, sending('PATCH', { displayName: `${title}.md`, onConflict: 'keep_both' }, { keepalive: true }), titleIn),
}

export function changedPageIn(error: unknown): { markdown: string; contentHash: string } | null {
  if (!(error instanceof PageRequestError) || error.status !== 409) return null
  const conflict = pageConflictSchema.safeParse(error.details)
  return conflict.success ? conflict.data : null
}
