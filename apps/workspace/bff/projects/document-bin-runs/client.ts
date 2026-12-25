import { json } from '@/lib/api/json-client'
import { requestAs } from '@/lib/projects/run-client'
import { documentBinRunSchema, documentBinTermsSchema, type DocumentBinRunView, type DocumentBinTerms } from './types'

export const DOCUMENT_BIN_RUNS_PATH = '/api/documents/bin-runs'

const runPath = (runId: string) => `${DOCUMENT_BIN_RUNS_PATH}/${encodeURIComponent(runId)}`

export function fetchDocumentBinTerms(): Promise<DocumentBinTerms> {
  return requestAs(documentBinTermsSchema, DOCUMENT_BIN_RUNS_PATH)
}

export function startDocumentBinRun(documentIds: readonly string[], folderIds: readonly string[] = []): Promise<DocumentBinRunView> {
  return requestAs(
    documentBinRunSchema,
    DOCUMENT_BIN_RUNS_PATH,
    json('POST', folderIds.length > 0 ? { documentIds, folderIds } : { documentIds })
  )
}

export function fetchDocumentBinRun(runId: string): Promise<DocumentBinRunView> {
  return requestAs(documentBinRunSchema, runPath(runId))
}

export function restoreDocumentBinRun(runId: string): Promise<DocumentBinRunView> {
  return requestAs(documentBinRunSchema, `${runPath(runId)}/restore`, { method: 'POST' })
}
