import { collectPages, MAX_PAGE_LIMIT } from '@/lib/api/offset-page'
import {
  nextRevisionUploadedSchema,
  olderTitleBlockSchema,
  sheetRevisionsResponseSchema,
  sheetRevisionViewSchema,
  type NextRevisionUploaded,
  type OlderRevisionChoice,
  type OlderTitleBlock,
  type SheetRevisionsResponse,
  type SheetRevisionView,
} from './sheet-revisions-wire'

export type RevisionsFetch = (path: string, init?: RequestInit) => Promise<Response>

const defaultFetch: RevisionsFetch = (path, init) => fetch(path, init)
const revisionsPath = (documentId: string) => `/api/documents/${encodeURIComponent(documentId)}/revisions`

export class RevisionsRequestError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
    this.name = 'RevisionsRequestError'
  }
}

/** The upload waits for a yes: its title block reads older than the current revision's. */
export class OlderTitleBlockRefusal extends Error {
  constructor(readonly older: OlderTitleBlock) {
    super('older_title_block')
    this.name = 'OlderTitleBlockRefusal'
  }
}

async function answer<T>(response: Response, parse: (value: unknown) => T): Promise<T> {
  const body: unknown = await response.json().catch(() => null)
  if (response.ok) return parse(body)
  const details = (body as { details?: unknown } | null)?.details
  const older = olderTitleBlockSchema.safeParse(details)
  if (response.status === 409 && older.success) throw new OlderTitleBlockRefusal(older.data)
  const message = (body as { error?: unknown } | null)?.error
  throw new RevisionsRequestError(response.status, typeof message === 'string' ? message : `Request failed with ${response.status}`)
}

/** All of a sheet's revisions, newest first, page by page. */
export async function readSheetRevisions(documentId: string, run: RevisionsFetch = defaultFetch): Promise<SheetRevisionsResponse> {
  const revisions = await collectPages(async (cursor) => {
    const query = new URLSearchParams({ limit: String(MAX_PAGE_LIMIT), ...(cursor ? { cursor } : {}) })
    const page = await answer(await run(`${revisionsPath(documentId)}?${query}`, { method: 'GET' }), (value) => sheetRevisionsResponseSchema.parse(value))
    return { items: page.revisions, nextCursor: page.nextCursor }
  })
  return { documentId, revisions, nextCursor: null }
}

export async function readSheetRevision(documentId: string, versionId: string, run: RevisionsFetch = defaultFetch): Promise<SheetRevisionView> {
  return answer(await run(`${revisionsPath(documentId)}/${encodeURIComponent(versionId)}`, { method: 'GET' }), (value) =>
    sheetRevisionViewSchema.parse(value)
  )
}

/** Uploads a file as the sheet's next revision. Throws OlderTitleBlockRefusal while `olderRevision` is `warn` and the file reads older. */
export async function uploadNextRevision(
  documentId: string,
  file: File,
  olderRevision: OlderRevisionChoice,
  run: RevisionsFetch = defaultFetch
): Promise<NextRevisionUploaded> {
  const form = new FormData()
  form.set('file', file)
  form.set('olderRevision', olderRevision)
  return answer(await run(revisionsPath(documentId), { method: 'POST', body: form }), (value) => nextRevisionUploadedSchema.parse(value))
}
