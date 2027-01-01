import { z } from 'zod'
import { linkFolderRequestSchema, type HeldProjects } from './wire'

export const LINKS_AT_ONCE = 500

const folderLinkSchema = z.object({ projectId: z.uuid(), folder: linkFolderRequestSchema.shape.folder, confirmed: linkFolderRequestSchema.shape.confirmed })
export type FolderLink = z.infer<typeof folderLinkSchema>

export const folderLinksSchema = z.object({ links: z.array(folderLinkSchema).min(1).max(LINKS_AT_ONCE) })

export interface LinkedAtOnce {
  linked: FolderLink[]
  failed: (FolderLink & { reason: string; held?: HeldProjects })[]
}
