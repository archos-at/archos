import { z } from 'zod'
import { MAX_ENSURE_PATHS } from '@/lib/projects/folders'
import { MAX_PAGE_LIMIT, pageQueryShape } from '@/lib/api/offset-page'

export const folderPageShape = {
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_LIMIT)
    .optional()
    .describe(`Folders per page, at most ${MAX_PAGE_LIMIT}. Without it, every folder.`),
  cursor: pageQueryShape.cursor,
}

export const shelfFolderListQuerySchema = z.object(folderPageShape)

export const folderListQuerySchema = z.object({
  counts: z
    .literal('true')
    .optional()
    .describe('Project folders only: adds `documentCount` per folder: the documents filed directly in it, without versions replaced by another in the same folder.'),
  ...folderPageShape,
})

export const createFolderSchema = z.object({
  name: z.string().min(1).max(255),
  parentId: z.guid().nullable().optional(),
})

export const updateFolderSchema = z
  .object({
    name: z.string().min(1).max(255).optional(),
    parentId: z.guid().nullable().optional(),
    description: z.string().max(2000).nullable().optional(),
  })
  .refine((body) => body.name !== undefined || body.parentId !== undefined || body.description !== undefined, {
    message: 'Nothing to update.',
  })

export const ensureFoldersSchema = z.object({
  parentId: z.guid().nullable().optional(),
  paths: z.array(z.string().min(1).max(4096)).max(MAX_ENSURE_PATHS),
})
