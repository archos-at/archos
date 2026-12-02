import { z } from 'zod'
import { NAME_CONFLICT_REASON, NAME_CONFLICT_RESOLUTIONS, type NameConflict } from '@/lib/documents/name-conflict-wire'
import { defineLifecycle } from '@/shared/lifecycle/define-lifecycle'

export const DOCUMENT_COPY_RUN_MAX = 1000

export const DOCUMENT_COPY_RUN_STATUSES = ['copying', 'copied', 'removing', 'removed', 'failed'] as const
export type DocumentCopyRunStatus = (typeof DOCUMENT_COPY_RUN_STATUSES)[number]

export const COPY_REFUSALS = [
  'forbidden',
  'gone',
  'held',
  'ifc_restricted',
  'legal_hold',
  'into_itself',
  'unreadable',
  'too_many',
  'not_empty',
  'failed',
] as const
export type CopyRefusalReason = (typeof COPY_REFUSALS)[number]

export const COPY_CHOICES = ['replace', 'keep_both'] as const
export type CopyChoice = (typeof COPY_CHOICES)[number]

export type DocumentCopyRunScope = 'project' | 'office_shelf' | 'personal'

export interface CopyItem {
  kind?: 'folder'
  id: string
  name: string
  into?: string
  choice?: CopyChoice
  replaces?: string
}

export interface CopiedItem {
  kind?: 'folder'
  id: string
  copyId: string
  filename: string
  replaced?: true
}

export interface CopyRefusal {
  kind?: 'folder'
  id: string
  reason: CopyRefusalReason
}

export interface CopyConflict {
  documentId: string
  conflict: NameConflict
}

export const DOCUMENT_COPY_RUN_LIFECYCLE = defineLifecycle<DocumentCopyRunStatus, 'finish' | 'resolve' | 'remove' | 'fail'>({
  id: 'document-copy-run',
  initial: 'copying',
  states: {
    copying: { on: { finish: 'copied', fail: 'failed' } },
    copied: { on: { resolve: 'copying', remove: 'removing' } },
    removing: { on: { finish: 'removed', fail: 'failed' } },
    removed: { type: 'final' },
    failed: { on: { remove: 'removing' } },
  },
})

export const DOCUMENT_COPY_RUN_WORKING: readonly DocumentCopyRunStatus[] = DOCUMENT_COPY_RUN_LIFECYCLE.sourcesOf('fail')

export const startDocumentCopyRunSchema = z
  .object({
    documentIds: z.array(z.guid()).max(DOCUMENT_COPY_RUN_MAX),
    folderIds: z.array(z.guid()).max(DOCUMENT_COPY_RUN_MAX).optional(),
    folderId: z.guid().nullable(),
  })
  .refine((input) => input.documentIds.length + (input.folderIds?.length ?? 0) > 0, {
    message: 'Name at least one document or folder.',
  })
export type StartDocumentCopyRun = z.infer<typeof startDocumentCopyRunSchema>

export const resolveDocumentCopyRunSchema = z.object({
  choices: z
    .array(z.object({ documentId: z.guid(), choice: z.enum([...COPY_CHOICES, 'skip']) }))
    .min(1)
    .max(DOCUMENT_COPY_RUN_MAX),
})
export type ResolveDocumentCopyRun = z.infer<typeof resolveDocumentCopyRunSchema>

export const documentCopyRunParamsSchema = z.object({ runId: z.guid() })

const nameConflictSchema = z.object({
  reason: z.literal(NAME_CONFLICT_REASON),
  name: z.string(),
  folderId: z.string().nullable(),
  existingDocumentId: z.string(),
  existingName: z.string(),
  suggestedName: z.string(),
  choices: z.array(z.enum(NAME_CONFLICT_RESOLUTIONS)).readonly().optional(),
})

const folderKind = z.literal('folder').optional()

const refusalSchema = z.object({ kind: folderKind, id: z.string(), reason: z.enum(COPY_REFUSALS) })

export const documentCopyRunSchema = z.object({
  id: z.string(),
  status: z.enum(DOCUMENT_COPY_RUN_STATUSES),
  folderId: z.string().nullable(),
  total: z.number().int().nonnegative(),
  copied: z.array(
    z.object({ kind: folderKind, id: z.string(), copyId: z.string(), filename: z.string(), replaced: z.literal(true).optional() })
  ),
  refused: z.array(refusalSchema),
  conflicts: z.array(z.object({ documentId: z.string(), conflict: nameConflictSchema })),
  skipped: z.array(z.string()),
  removed: z.array(z.string()),
  removeFailed: z.array(refusalSchema),
})
export type DocumentCopyRunView = z.infer<typeof documentCopyRunSchema>

export function isCopyRunWorking(run: Pick<DocumentCopyRunView, 'status'>): boolean {
  return DOCUMENT_COPY_RUN_WORKING.includes(run.status)
}

export function removableCopies(run: Pick<DocumentCopyRunView, 'copied'>): number {
  return run.copied.filter((item) => !item.replaced).length
}
