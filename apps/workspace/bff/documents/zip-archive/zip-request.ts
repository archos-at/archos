import { z } from 'zod'

export const ZIP_MAX_FILES = 1_000
export const ZIP_MAX_BYTES = 1024 * 1024 * 1024
export const ZIP_KEPT_SECONDS = 60 * 60

export const ZIP_REFUSALS = ['too-many-files', 'too-large', 'nothing-to-download'] as const
export type ZipRefusal = (typeof ZIP_REFUSALS)[number]

const archiveName = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[^/\\\u0000-\u001f\u007f]+$/)

const shelfFields = {
  scope: z.enum(['project', 'office_shelf', 'personal']),
  projectId: z.guid().optional(),
}

export const zipRequestSchema = z
  .union([
    z.object({ ...shelfFields, documentIds: z.array(z.guid()).min(1).max(ZIP_MAX_FILES), name: archiveName }),
    z.object({ ...shelfFields, folderId: z.guid() }),
  ])
  .refine((request) => (request.scope === 'project') === (request.projectId !== undefined), {
    message: 'projectId names the project shelf, and only it',
  })
export type ZipRequest = z.infer<typeof zipRequestSchema>

export type ZipDownloadState =
  | { state: 'preparing' }
  | { state: 'ready'; downloadUrl: string; filename: string; files: number }
  | { state: 'failed'; reason: ZipRefusal | null }

export interface ZipStarted {
  jobId: string
  files: number
  bytes: number
}
