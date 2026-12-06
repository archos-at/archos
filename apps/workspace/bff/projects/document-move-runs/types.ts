import { z } from 'zod'
import { NAME_CONFLICT_REASON, NAME_CONFLICT_RESOLUTIONS, type NameConflict } from '@/lib/documents/name-conflict-wire'
import { defineLifecycle } from '@/shared/lifecycle/define-lifecycle'

export const DOCUMENT_MOVE_RUN_MAX = 1000

export const DOCUMENT_MOVE_RUN_STATUSES = ['moving', 'moved', 'returning', 'returned', 'failed'] as const
export type DocumentMoveRunStatus = (typeof DOCUMENT_MOVE_RUN_STATUSES)[number]

export const MOVE_ITEM_KINDS = ['document', 'folder'] as const
export type MoveItemKind = (typeof MOVE_ITEM_KINDS)[number]

export const MOVE_REFUSALS = ['forbidden', 'gone', 'into_itself', 'name_taken', 'ifc_restricted', 'in_flight', 'failed'] as const
export type MoveRefusalReason = (typeof MOVE_REFUSALS)[number]

export const MOVE_CHOICES = ['replace', 'keep_both'] as const
export type MoveChoice = (typeof MOVE_CHOICES)[number]

export type DocumentMoveRunScope = 'project' | 'office_shelf' | 'personal'

export interface MoveItem {
  kind: MoveItemKind
  id: string
  from: string | null
  choice?: MoveChoice
}

export interface MovedItem {
  kind: MoveItemKind
  id: string
  from: string | null
  filename?: string
  replacedInto?: string
}

export interface MoveRefusal {
  kind: MoveItemKind
  id: string
  reason: MoveRefusalReason
}

const nameConflictSchema = z.object({
  reason: z.literal(NAME_CONFLICT_REASON),
  name: z.string(),
  folderId: z.string().nullable(),
  existingDocumentId: z.string(),
  existingName: z.string(),
  suggestedName: z.string(),
  choices: z.array(z.enum(NAME_CONFLICT_RESOLUTIONS)).readonly().optional(),
})

export interface MoveConflict {
  documentId: string
  conflict: NameConflict
}

export const DOCUMENT_MOVE_RUN_LIFECYCLE = defineLifecycle<DocumentMoveRunStatus, 'finish' | 'resolve' | 'return' | 'fail'>({
  id: 'document-move-run',
  initial: 'moving',
  states: {
    moving: { on: { finish: 'moved', fail: 'failed' } },
    moved: { on: { resolve: 'moving', return: 'returning' } },
    returning: { on: { finish: 'returned', fail: 'failed' } },
    returned: { type: 'final' },
    failed: { on: { return: 'returning' } },
  },
})

export const DOCUMENT_MOVE_RUN_WORKING: readonly DocumentMoveRunStatus[] = DOCUMENT_MOVE_RUN_LIFECYCLE.sourcesOf('fail')

const moveItemRefSchema = z.object({ kind: z.enum(MOVE_ITEM_KINDS), id: z.guid() })

export const startDocumentMoveRunSchema = z.object({
  items: z.array(moveItemRefSchema).min(1).max(DOCUMENT_MOVE_RUN_MAX),
  folderId: z.guid().nullable(),
})
export type StartDocumentMoveRun = z.infer<typeof startDocumentMoveRunSchema>

export const resolveDocumentMoveRunSchema = z.object({
  choices: z
    .array(z.object({ documentId: z.guid(), choice: z.enum([...MOVE_CHOICES, 'skip']) }))
    .min(1)
    .max(DOCUMENT_MOVE_RUN_MAX),
})
export type ResolveDocumentMoveRun = z.infer<typeof resolveDocumentMoveRunSchema>

export const documentMoveRunParamsSchema = z.object({ runId: z.guid() })

const itemSchema = z.object({ kind: z.enum(MOVE_ITEM_KINDS), id: z.string() })
const refusalSchema = itemSchema.extend({ reason: z.enum(MOVE_REFUSALS) })

export const documentMoveRunSchema = z.object({
  id: z.string(),
  status: z.enum(DOCUMENT_MOVE_RUN_STATUSES),
  folderId: z.string().nullable(),
  total: z.number().int().nonnegative(),
  moved: z.array(itemSchema.extend({ filename: z.string().optional(), replacedInto: z.string().optional() })),
  refused: z.array(refusalSchema),
  conflicts: z.array(z.object({ documentId: z.string(), conflict: nameConflictSchema })),
  skipped: z.array(z.string()),
  returned: z.array(itemSchema),
  returnFailed: z.array(refusalSchema),
})
export type DocumentMoveRunView = z.infer<typeof documentMoveRunSchema>

export function isMoveRunWorking(run: Pick<DocumentMoveRunView, 'status'>): boolean {
  return DOCUMENT_MOVE_RUN_WORKING.includes(run.status)
}
