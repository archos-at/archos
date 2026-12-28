import { z } from 'zod'
import { linkRequestSchema } from './wire'

export const LINKS_AT_ONCE = 500

const folderLinkSchema = z.object({ projectId: z.uuid(), folder: linkRequestSchema.shape.folder })
export type FolderLink = z.infer<typeof folderLinkSchema>

export const folderLinksSchema = z.object({ links: z.array(folderLinkSchema).min(1).max(LINKS_AT_ONCE) })

export interface LinkedAtOnce {
  linked: FolderLink[]
  failed: (FolderLink & { reason: string })[]
}
