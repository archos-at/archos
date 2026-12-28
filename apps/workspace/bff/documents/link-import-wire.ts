import { z } from 'zod'
import { nameConflictResolutionSchema } from '@/lib/documents/name-conflict'

export const MAX_LINKS_PER_IMPORT = 20

const publicAddress = z
  .url({ protocol: /^https$/, message: 'url must be an https address' })
  .max(2_000)
  .describe('The https address of the file itself, as the page or the person gives it.')

export const linkImportRequestSchema = z.object({
  links: z
    .array(
      z.object({
        url: publicAddress,
        name: z.string().trim().min(1).max(255).optional().describe('The file name to keep it under, with its extension. Default: the name the server gives.'),
      }),
    )
    .min(1)
    .max(MAX_LINKS_PER_IMPORT)
    .describe('The files to fetch.'),
  folderId: z.string().optional().describe('From folder-list; omit for the root.'),
  onConflict: nameConflictResolutionSchema.optional(),
})
export type LinkImportRequest = z.infer<typeof linkImportRequestSchema>

export interface LinkImportFiled {
  readonly url: string
  readonly documentId: string
  readonly filename: string
}

export interface LinkImportFailed {
  readonly url: string
  readonly filename?: string
  readonly reason: string
}

export interface LinkImportAnswer {
  readonly filed: readonly LinkImportFiled[]
  readonly failed: readonly LinkImportFailed[]
}
