import type { ZodType } from 'zod'
import { documentBinRunSchema, documentBinTermsSchema, type DocumentBinRunView, type DocumentBinTerms } from './types'

export const DOCUMENT_BIN_RUNS_PATH = '/api/documents/bin-runs'

const runPath = (runId: string) => `${DOCUMENT_BIN_RUNS_PATH}/${encodeURIComponent(runId)}`

export class DocumentBinRunRequestError extends Error {
  constructor(readonly status: number) {
    super(`Request failed with ${status}`)
    this.name = 'DocumentBinRunRequestError'
  }
}

async function requestAs<T>(schema: ZodType<T, unknown>, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init)
  if (!response.ok) throw new DocumentBinRunRequestError(response.status)
  return schema.parse(await response.json())
}

export function fetchDocumentBinTerms(): Promise<DocumentBinTerms> {
  return requestAs(documentBinTermsSchema, DOCUMENT_BIN_RUNS_PATH)
}

export function startDocumentBinRun(documentIds: readonly string[], folderIds: readonly string[] = []): Promise<DocumentBinRunView> {
  return requestAs(documentBinRunSchema, DOCUMENT_BIN_RUNS_PATH, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(folderIds.length > 0 ? { documentIds, folderIds } : { documentIds }),
  })
}

export function fetchDocumentBinRun(runId: string): Promise<DocumentBinRunView> {
  return requestAs(documentBinRunSchema, runPath(runId))
}

export function restoreDocumentBinRun(runId: string): Promise<DocumentBinRunView> {
  return requestAs(documentBinRunSchema, `${runPath(runId)}/restore`, { method: 'POST' })
}
