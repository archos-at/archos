import type { ZodType } from 'zod'
import {
  copyTargetListSchema,
  documentCopyRunSchema,
  type CopyChoice,
  type CopyTarget,
  type CopyTargetList,
  type DocumentCopyRunView,
} from './types'

export const DOCUMENT_COPY_RUNS_PATH = '/api/documents/copy-runs'

const runPath = (runId: string) => `${DOCUMENT_COPY_RUNS_PATH}/${encodeURIComponent(runId)}`

export class DocumentCopyRunRequestError extends Error {
  constructor(readonly status: number) {
    super(`Request failed with ${status}`)
    this.name = 'DocumentCopyRunRequestError'
  }
}

async function requestAs<T>(schema: ZodType<T, unknown>, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init)
  if (!response.ok) throw new DocumentCopyRunRequestError(response.status)
  return schema.parse(await response.json())
}

const postJson = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

export interface CopySelection {
  documentIds: readonly string[]
  folderIds: readonly string[]
}

export const COPY_TARGETS_PATH = '/api/documents/copy-targets'

export function startDocumentCopyRun(
  { documentIds, folderIds }: CopySelection,
  folderId: string | null,
  target?: CopyTarget
): Promise<DocumentCopyRunView> {
  const body = {
    documentIds,
    ...(folderIds.length > 0 ? { folderIds } : {}),
    folderId,
    ...(target ? { target } : {}),
  }
  return requestAs(documentCopyRunSchema, DOCUMENT_COPY_RUNS_PATH, postJson(body))
}

export function fetchCopyTargets(): Promise<CopyTargetList> {
  return requestAs(copyTargetListSchema, COPY_TARGETS_PATH)
}

export function fetchDocumentCopyRun(runId: string): Promise<DocumentCopyRunView> {
  return requestAs(documentCopyRunSchema, runPath(runId))
}

export function resolveDocumentCopyRun(
  runId: string,
  choices: readonly { documentId: string; choice: CopyChoice | 'skip' }[]
): Promise<DocumentCopyRunView> {
  return requestAs(documentCopyRunSchema, `${runPath(runId)}/resolve`, postJson({ choices }))
}

export function undoDocumentCopyRun(runId: string): Promise<DocumentCopyRunView> {
  return requestAs(documentCopyRunSchema, `${runPath(runId)}/undo`, { method: 'POST' })
}
