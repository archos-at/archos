import { z } from 'zod'
import { decodeDocumentListCursor } from '@/lib/documents/list-cursor'
import type { DocumentShelf } from '@/lib/documents/shelf'

export const BIN_PAGE_SIZE = 50
export const BIN_PAGE_MAX = 200
export const BIN_ENTRY_RUN_MAX = 1000

export const binListQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(BIN_PAGE_MAX)
    .optional(),
  cursor: z
    .string()
    .max(200)
    .refine((value) => decodeDocumentListCursor(value) !== null, { message: 'Invalid cursor' })
    .optional(),
})
export type BinListQuery = z.infer<typeof binListQuerySchema>

export const RESTORE_BLOCKED = ['folder_read_only', 'project_closed', 'no_write'] as const
export type RestoreBlocked = (typeof RESTORE_BLOCKED)[number]

export const binEntrySchema = z.object({
  folderId: z.string(),
  name: z.string(),
  path: z.string(),
  deletedAt: z.string(),
  deletedBy: z.object({ userId: z.string().nullable(), name: z.string().nullable() }),
  purgeAfter: z.string(),
  status: z.string(),
  documents: z.number(),
  folders: z.number(),
  canRestore: z.boolean(),
  restoreBlocked: z.enum(RESTORE_BLOCKED).nullable().optional(),
  document: z.object({ id: z.string(), name: z.string(), isPage: z.boolean() }).nullable(),
  subpages: z.number().int().nonnegative().default(0),
})
export type BinEntryWire = z.infer<typeof binEntrySchema>

export const binListingSchema = z.object({
  entries: z.array(binEntrySchema),
  canPurge: z.boolean(),
  purgeable: z.number().int().nonnegative(),
  nextCursor: z.string().nullable(),
})
export type BinListingWire = z.infer<typeof binListingSchema>

export { documentBinResultSchema, type DocumentBinResult } from './document-bin-wire'

export const documentRestoreResultSchema = z.object({
  documentId: z.string(),
  folderId: z.string().nullable(),
  restoredTo: z.enum(['original', 'root']),
  subpages: z.number().int().nonnegative().default(0),
})
export type DocumentRestoreResult = z.infer<typeof documentRestoreResultSchema>

export const BINNED_WITH_FOLDER_REASON = 'binned-with-folder'
export const BINNED_WITH_PAGE_REASON = 'binned-with-page'
export const DOCUMENT_NOT_IN_BIN_REASON = 'document-not-in-bin'
export const DOCUMENT_HAS_NO_BIN_REASON = 'document-has-no-bin'
export const NORM_HAS_NO_BIN_REASON = 'norm-has-no-bin'

export function binPathOf(shelf: DocumentShelf): string {
  switch (shelf.kind) {
    case 'project':
      return `/api/projects/${encodeURIComponent(shelf.projectId)}/bin`
    case 'office_shelf':
      return '/api/office-shelf/bin'
    case 'personal':
      return '/api/personal-shelf/bin'
  }
}
