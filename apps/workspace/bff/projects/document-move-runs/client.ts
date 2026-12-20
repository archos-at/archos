import type { ZodType } from 'zod'
import { documentMoveRunSchema, type DocumentMoveRunView, type MoveChoice, type MoveItemKind } from './types'

export const DOCUMENT_MOVE_RUNS_PATH = '/api/documents/move-runs'

const runPath = (runId: string) => `${DOCUMENT_MOVE_RUNS_PATH}/${encodeURIComponent(runId)}`

export class DocumentMoveRunRequestError extends Error {
  constructor(readonly status: number) {
    super(`Request failed with ${status}`)
    this.name = 'DocumentMoveRunRequestError'
  }
}

async function requestAs<T>(schema: ZodType<T, unknown>, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init)
  if (!response.ok) throw new DocumentMoveRunRequestError(response.status)
  return schema.parse(await response.json())
}

const postJson = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

export function startDocumentMoveRun(
  items: readonly { kind: MoveItemKind; id: string }[],
  folderId: string | null
): Promise<DocumentMoveRunView> {
  return requestAs(documentMoveRunSchema, DOCUMENT_MOVE_RUNS_PATH, postJson({ items, folderId }))
}

export function fetchDocumentMoveRun(runId: string): Promise<DocumentMoveRunView> {
  return requestAs(documentMoveRunSchema, runPath(runId))
}

export function resolveDocumentMoveRun(
  runId: string,
  choices: readonly { documentId: string; choice: MoveChoice | 'skip' }[]
): Promise<DocumentMoveRunView> {
  return requestAs(documentMoveRunSchema, `${runPath(runId)}/resolve`, postJson({ choices }))
}

export function undoDocumentMoveRun(runId: string): Promise<DocumentMoveRunView> {
  return requestAs(documentMoveRunSchema, `${runPath(runId)}/undo`, { method: 'POST' })
}
