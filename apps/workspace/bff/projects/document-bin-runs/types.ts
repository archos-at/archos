import { z } from 'zod'
import { defineLifecycle } from '@/shared/lifecycle/define-lifecycle'

export const DOCUMENT_BIN_RUN_MAX = 1000

export const DOCUMENT_BIN_RUN_STATUSES = ['binning', 'binned', 'restoring', 'restored', 'failed'] as const
export type DocumentBinRunStatus = (typeof DOCUMENT_BIN_RUN_STATUSES)[number]

export const DOCUMENT_BIN_REFUSALS = ['forbidden', 'legal_hold', 'held', 'gone', 'failed'] as const
export type DocumentBinRefusalReason = (typeof DOCUMENT_BIN_REFUSALS)[number]

export interface DocumentBinRefusal {
  documentId: string
  reason: DocumentBinRefusalReason
}

export interface FolderBinRefusal {
  folderId: string
  reason: DocumentBinRefusalReason
}

export type DocumentBinRunScope = 'project' | 'office_shelf' | 'personal'

export const DOCUMENT_BIN_RUN_LIFECYCLE = defineLifecycle<DocumentBinRunStatus, 'finish' | 'restore' | 'fail'>({
  id: 'document-bin-run',
  initial: 'binning',
  states: {
    binning: { on: { finish: 'binned', fail: 'failed' } },
    binned: { on: { restore: 'restoring' } },
    restoring: { on: { finish: 'restored', fail: 'failed' } },
    restored: { type: 'final' },
    failed: { on: { restore: 'restoring' } },
  },
})

export const DOCUMENT_BIN_RUN_WORKING: readonly DocumentBinRunStatus[] = DOCUMENT_BIN_RUN_LIFECYCLE.sourcesOf('fail')

export const startDocumentBinRunSchema = z
  .object({
    documentIds: z.array(z.guid()).max(DOCUMENT_BIN_RUN_MAX).default([]),
    folderIds: z.array(z.guid()).max(DOCUMENT_BIN_RUN_MAX).default([]),
  })
  .refine((input) => input.documentIds.length + input.folderIds.length > 0, { message: 'Name at least one file or folder.' })
export type StartDocumentBinRun = z.input<typeof startDocumentBinRunSchema>

export const documentBinRunParamsSchema = z.object({ runId: z.guid() })

const refusalSchema = z.object({ documentId: z.string(), reason: z.enum(DOCUMENT_BIN_REFUSALS) })
const folderRefusalSchema = z.object({ folderId: z.string(), reason: z.enum(DOCUMENT_BIN_REFUSALS) })

export const documentBinRunSchema = z.object({
  id: z.string(),
  status: z.enum(DOCUMENT_BIN_RUN_STATUSES),
  total: z.number().int().nonnegative(),
  done: z.number().int().nonnegative(),
  binned: z.array(z.string()),
  refused: z.array(refusalSchema),
  restored: z.array(z.string()),
  restoreFailed: z.array(refusalSchema),
  restorableUntil: z.string().nullable(),
  subpages: z.number().int().nonnegative().default(0),
  folders: z.object({
    binned: z.array(z.string()),
    refused: z.array(folderRefusalSchema),
    restored: z.array(z.string()),
    restoreFailed: z.array(folderRefusalSchema),
  }),
})
export type DocumentBinRunView = z.infer<typeof documentBinRunSchema>

export const documentBinTermsSchema = z.object({ restorableUntil: z.string() })
export type DocumentBinTerms = z.infer<typeof documentBinTermsSchema>

export function isBinRunWorking(run: Pick<DocumentBinRunView, 'status'>): boolean {
  return DOCUMENT_BIN_RUN_WORKING.includes(run.status)
}
