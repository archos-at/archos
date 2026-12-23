import { z } from 'zod'
import { NAME_CONFLICT_REASON, NAME_CONFLICT_RESOLUTIONS, type NameConflict } from '@/lib/documents/name-conflict-wire'
import { defineLifecycle } from '@/shared/lifecycle/define-lifecycle'

export const DOCUMENT_COPY_RUN_MAX = 1000

export const DOCUMENT_COPY_RUN_STATUSES = ['copying', 'copied', 'removing', 'removed', 'failed'] as const
export type DocumentCopyRunStatus = (typeof DOCUMENT_COPY_RUN_STATUSES)[number]

export const COPY_REFUSALS = [
  'forbidden',
  'gone',
  'file_missing',
  'held',
  'licensed',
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

export const copyTargetSchema = z.discriminatedUnion('scope', [
  z.object({ scope: z.literal('project'), projectId: z.guid() }),
  z.object({ scope: z.literal('office_shelf') }),
  z.object({ scope: z.literal('personal') }),
])
export type CopyTarget = z.infer<typeof copyTargetSchema>

export function sameCopyTarget(a: CopyTarget, b: CopyTarget): boolean {
  return a.scope === b.scope && (a.scope !== 'project' || (b.scope === 'project' && a.projectId === b.projectId))
}

export const copyTargetListSchema = z.object({
  targets: z.array(
    z.discriminatedUnion('scope', [
      z.object({ scope: z.literal('project'), projectId: z.string(), name: z.string() }),
      z.object({
        scope: z.literal('office_shelf'),
        takes: z.enum(['everything', 'pages']).describe('`pages`: the caller may copy pages there, and no other file or folder.'),
      }),
      z.object({ scope: z.literal('personal') }),
    ])
  ),
})
export type CopyTargetList = z.infer<typeof copyTargetListSchema>
export type CopyTargetOption = CopyTargetList['targets'][number]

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
    target: copyTargetSchema
      .optional()
      .describe(
        'The shelf to copy into, of the same organization: another project (`projectId`), the office shelf, or the caller’s ' +
          'own shelf (`personal`). Omitted: the shelf the documents lie on. `folderId` is a folder of that shelf.'
      ),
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
  target: copyTargetSchema,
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
