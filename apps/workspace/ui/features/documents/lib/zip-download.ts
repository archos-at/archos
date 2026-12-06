import { startBrowserDownload } from '@/lib/browser-download'
import type { ZipDownloadState, ZipRefusal, ZipStarted } from '@/lib/documents/zip-archive/zip-request'
import type { FileShelf } from './file-shelf'

export type ZipTarget = { documentIds: readonly string[]; folderIds?: readonly string[]; name: string } | { folderId: string }

export interface ZipToast {
  preparing(files: number): void
  ready(filename: string): void
  refused(reason: ZipRefusal | null): void
}

const FIRST_WAIT_MS = 1_500
const LONGEST_WAIT_MS = 5_000
const GIVE_UP_MS = 30 * 60_000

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

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function refusalIn(body: unknown): ZipRefusal | null {
  const reason = (body as { details?: { reason?: unknown } } | null)?.details?.reason
  return reason === 'too-many-files' || reason === 'too-large' || reason === 'nothing-to-download' ? reason : null
}

async function waitForZip(jobId: string, toast: ZipToast): Promise<void> {
  const until = Date.now() + GIVE_UP_MS
  for (let wait = FIRST_WAIT_MS; Date.now() < until; wait = Math.min(LONGEST_WAIT_MS, wait * 1.5)) {
    await sleep(wait)
    const response = await fetch(`/api/documents/zip/${encodeURIComponent(jobId)}`)
    if (!response.ok) return toast.refused(null)
    const state = (await response.json()) as ZipDownloadState
    if (state.state === 'preparing') continue
    if (state.state === 'failed') return toast.refused(state.reason)
    startBrowserDownload(state.downloadUrl, state.filename)
    return toast.ready(state.filename)
  }
  toast.refused(null)
}

export async function downloadAsZip(body: Record<string, unknown>, toast: ZipToast): Promise<void> {
  try {
    const response = await fetch('/api/documents/zip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const answer: unknown = await response.json().catch(() => null)
    if (!response.ok) return toast.refused(refusalIn(answer))
    const started = answer as ZipStarted
    toast.preparing(started.files)
    await waitForZip(started.jobId, toast)
  } catch {
    toast.refused(null)
  }
}
