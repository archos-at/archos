import { z } from 'zod'
import type { CreatePageRequest, EditPageRequest } from '@/lib/pages/page-wire'
import { pageRefusal, type PageRefusal } from './page-refusal'

const placedPageSchema = z.object({ id: z.string(), title: z.string(), scope: z.string(), projectId: z.string().nullable() })
/** A page by its name and place, for one who writes it without drawing it. */
export type PlacedPage = z.infer<typeof placedPageSchema>

export type Written<T> = { ok: true; page: T } | { ok: false; refusal: PageRefusal | null }

const pagePath = (documentId: string): string => `/api/documents/${encodeURIComponent(documentId)}/page`

async function write<T>(path: string, method: 'POST' | 'PATCH', request: CreatePageRequest | EditPageRequest, read: (answer: unknown) => T): Promise<Written<T>> {
  const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) })
  const answer: unknown = await response.json().catch(() => null)
  return response.ok ? { ok: true, page: read(answer) } : { ok: false, refusal: pageRefusal(response.status, answer) }
}

export const createPageWith = (page: CreatePageRequest & { markdown: string }): Promise<Written<PlacedPage>> =>
  write('/api/pages', 'POST', page, (answer) => z.object({ page: placedPageSchema }).parse(answer).page)

export const appendToPage = (documentId: string, markdown: string): Promise<Written<null>> =>
  write(pagePath(documentId), 'PATCH', { insert: [{ markdown, position: 'end' }] }, () => null)

export const isPageGone = async (documentId: string): Promise<boolean> => (await fetch(pagePath(documentId))).status === 404
