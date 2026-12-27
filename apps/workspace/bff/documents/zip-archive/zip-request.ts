import { z } from 'zod'

export const ZIP_MAX_FILES = 1_000
export const ZIP_MAX_PAGES = 200
export const ZIP_MAX_BYTES = 1024 * 1024 * 1024
export const ZIP_REQUEST_FIELD = 'request'

export const ZIP_REFUSALS = ['too-many-files', 'too-many-pages', 'too-large', 'nothing-to-download'] as const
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
    z
      .object({
        ...shelfFields,
        documentIds: z.array(z.guid()).max(ZIP_MAX_FILES),
        folderIds: z.array(z.guid()).max(ZIP_MAX_FILES).optional(),
        name: archiveName,
      })
      .refine((request) => request.documentIds.length + (request.folderIds?.length ?? 0) > 0, {
        message: 'Name at least one file or folder',
      }),
    z.object({ ...shelfFields, folderId: z.guid() }),
  ])
  .refine((request) => (request.scope === 'project') === (request.projectId !== undefined), {
    message: 'projectId names the project shelf, and only it',
  })
export type ZipRequest = z.infer<typeof zipRequestSchema>

export interface ZipChecked {
  files: number
  pages: number
  bytes: number
  filename: string
}
