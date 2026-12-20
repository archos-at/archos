import { z } from 'zod'

export const UPLOAD_LINK_SECONDS = 15 * 60

const MEDIA_TYPE = /^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+$/

export const uploadLinkRequestSchema = z.object({
  name: z.string().trim().min(1).max(255).describe('The file name, with its extension, e.g. "Grundriss EG.pdf".'),
  size: z
    .number()
    .int()
    .positive()
    .max(Number.MAX_SAFE_INTEGER)
    .describe('The file’s size in bytes. The PUT must send exactly this many, with this Content-Length.'),
  mimeType: z
    .string()
    .trim()
    .max(255)
    .regex(MEDIA_TYPE, 'mimeType must be a bare media type such as application/pdf')
    .optional()
    .describe('The media type, e.g. "application/pdf". Defaults to application/octet-stream.'),
})
export type UploadLinkRequest = z.infer<typeof uploadLinkRequestSchema>

export const stagedFileIdField = z
  .string()
  .uuid()
  .describe('The `stagedFileId` an upload link answered, once its PUT succeeded: files those bytes instead of `files`. Send `name` with it.')

export const stagedFileNameField = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .describe('The file name, with its extension, for the bytes `stagedFileId` names.')

export interface UploadLinkAnswer {
  readonly stagedFileId: string
  readonly expiresAt: string
  readonly put: {
    readonly method: 'PUT'
    readonly url: string
    readonly headers: Readonly<Record<string, string>>
  }
  readonly curl: string
  readonly then: {
    readonly operation: 'document-upload'
    readonly input: { readonly as: 'file'; readonly body: { readonly fields: { readonly stagedFileId: string; readonly name: string } } }
    readonly add: string
  }
}

export interface LinkedUploadReceived {
  readonly stagedFileId: string
  readonly size: number
  readonly sha256: string
  readonly next: string
}
