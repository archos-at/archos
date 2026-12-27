import { changeDocuments } from '@/lib/documents/document-changes'
import { UPLOAD_KEY_HEADER } from '@/lib/documents/upload-key'
import { isPictureType } from '@/lib/pages/page-pictures'
import type { PageView } from '@/lib/pages/page-wire'
import { PageRequestError, retryAfterIn } from './page-client'

export interface UploadedFile {
  readonly id: string
  readonly name: string
}

export interface UploadBeside {
  readonly originPath?: string
  readonly nameReleased?: boolean
  /** Sent again under the same key, the upload answers with the document the first sending made. */
  readonly key?: string
}

export async function uploadBesidePage(
  page: Pick<PageView, 'scope' | 'projectId' | 'folderId'>,
  file: File,
  { originPath, nameReleased = false, key }: UploadBeside = {}
): Promise<UploadedFile> {
  const form = new FormData()
  if (page.projectId) form.append('projectId', page.projectId)
  else form.append('scope', page.scope)
  if (page.folderId) form.append('folderId', page.folderId)
  form.append('onConflict', 'keep_both')
  if (originPath) form.append('originPath', originPath)
  if (nameReleased) form.append('screeningRelease', 'name')
  form.append('file', file)
  const response = await changeDocuments('/api/documents/upload', { method: 'POST', body: form, ...(key ? { headers: { [UPLOAD_KEY_HEADER]: key } } : {}) })
  const body = (await response.json().catch(() => ({}))) as { documentId?: string; error?: string; code?: string }
  if (!response.ok || !body.documentId) throw new PageRequestError(response.status, body.code ?? 'UNKNOWN', body.error ?? 'Upload failed', undefined, retryAfterIn(response))
  return { id: body.documentId, name: file.name }
}

export const isPicture = (file: File): boolean => isPictureType(file.type)

export const pictureSource = (documentId: string): string => `/api/documents/${encodeURIComponent(documentId)}/file`

export async function pictureLoaded(source: string): Promise<void> {
  const picture = new Image()
  picture.src = source
  await picture.decode().catch(() => undefined)
}
