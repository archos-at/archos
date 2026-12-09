import { ZIP_REQUEST_FIELD, type ZipChecked, type ZipRefusal } from '@/lib/documents/zip-archive/zip-request'
import type { FileShelf } from './file-shelf'

export type ZipTarget = { documentIds: readonly string[]; folderIds?: readonly string[]; name: string } | { folderId: string }

export interface ZipToast {
  downloading(filename: string, files: number): void
  refused(reason: ZipRefusal | null): void
}

const ZIP_ROUTE = '/api/documents/zip'
const FRAME_KEPT_MS = 10 * 60_000

export function zipRequestBody(shelf: Pick<FileShelf, 'source' | 'projectId'>, target: ZipTarget): Record<string, unknown> {
  const place =
    shelf.source === 'project'
      ? { scope: 'project', projectId: shelf.projectId ?? undefined }
      : { scope: shelf.source === 'office' ? 'office_shelf' : 'personal' }
  return 'folderId' in target
    ? { ...place, folderId: target.folderId }
    : {
        ...place,
        documentIds: [...target.documentIds],
        ...(target.folderIds && target.folderIds.length > 0 ? { folderIds: [...target.folderIds] } : {}),
        name: target.name,
      }
}

function refusalIn(body: unknown): ZipRefusal | null {
  const reason = (body as { details?: { reason?: unknown } } | null)?.details?.reason
  return reason === 'too-many-files' || reason === 'too-large' || reason === 'nothing-to-download' ? reason : null
}

function answeredIn(frame: HTMLIFrameElement): { reason: ZipRefusal | null } | null {
  try {
    const page = frame.contentDocument
    const text = page ? (page.body?.textContent ?? '') : null
    if (text === '') return null
    return { reason: text === null ? null : refusalIn(JSON.parse(text)) }
  } catch {
    return { reason: null }
  }
}

function saveThroughForm(body: Record<string, unknown>, refused: ZipToast['refused']): void {
  const frame = document.createElement('iframe')
  frame.name = `zip-download-${crypto.randomUUID()}`
  frame.hidden = true
  const onLoad = (): void => {
    const answer = answeredIn(frame)
    if (!answer) return
    frame.removeEventListener('load', onLoad)
    frame.remove()
    refused(answer.reason)
  }
  frame.addEventListener('load', onLoad)

  const form = document.createElement('form')
  form.method = 'post'
  form.action = `${ZIP_ROUTE}/download`
  form.target = frame.name
  form.hidden = true
  const field = document.createElement('input')
  field.type = 'hidden'
  field.name = ZIP_REQUEST_FIELD
  field.value = JSON.stringify(body)
  form.append(field)

  document.body.append(frame, form)
  form.submit()
  form.remove()
  window.setTimeout(() => frame.remove(), FRAME_KEPT_MS)
}

export async function downloadAsZip(body: Record<string, unknown>, toast: ZipToast): Promise<void> {
  try {
    const response = await fetch(ZIP_ROUTE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const answer: unknown = await response.json().catch(() => null)
    if (!response.ok) return toast.refused(refusalIn(answer))
    const checked = answer as ZipChecked
    saveThroughForm(body, toast.refused)
    toast.downloading(checked.filename, checked.files)
  } catch {
    toast.refused(null)
  }
}
