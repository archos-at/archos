import { json } from '@/lib/api/json-client'
import { requestAs } from '@/lib/projects/run-client'
import { documentMoveRunSchema, type DocumentMoveRunView, type MoveChoice, type MoveItemKind } from './types'

export const DOCUMENT_MOVE_RUNS_PATH = '/api/documents/move-runs'

const runPath = (runId: string) => `${DOCUMENT_MOVE_RUNS_PATH}/${encodeURIComponent(runId)}`

export function startDocumentMoveRun(
  items: readonly { kind: MoveItemKind; id: string }[],
  folderId: string | null
): Promise<DocumentMoveRunView> {
  return requestAs(documentMoveRunSchema, DOCUMENT_MOVE_RUNS_PATH, json('POST', { items, folderId }))
}

export function fetchDocumentMoveRun(runId: string): Promise<DocumentMoveRunView> {
  return requestAs(documentMoveRunSchema, runPath(runId))
}

export function resolveDocumentMoveRun(
  runId: string,
  choices: readonly { documentId: string; choice: MoveChoice | 'skip' }[]
): Promise<DocumentMoveRunView> {
  return requestAs(documentMoveRunSchema, `${runPath(runId)}/resolve`, json('POST', { choices }))
}

export function undoDocumentMoveRun(runId: string): Promise<DocumentMoveRunView> {
  return requestAs(documentMoveRunSchema, `${runPath(runId)}/undo`, { method: 'POST' })
}
