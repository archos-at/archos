import type { TrackedFile } from '../types'

interface RunningUpload {
  controller: AbortController
  discarded: boolean
}

const running = new Map<string, RunningUpload>()

export const isUploadRunning = (): boolean => [...running.values()].some(({ controller }) => !controller.signal.aborted)

function warnBeforeUnload(event: BeforeUnloadEvent): void {
  if (!isUploadRunning()) return
  event.preventDefault()
  event.returnValue = ''
}

export function uploadStarted(fileId: string, controller: AbortController): void {
  running.set(fileId, { controller, discarded: false })
  window.addEventListener('beforeunload', warnBeforeUnload)
}

export function abortUpload(fileId: string): void {
  running.get(fileId)?.controller.abort()
}

/** Aborting a file that has arrived in full would not keep the server from storing it, so its answer is awaited and the document deleted. */
export function discardUpload({ id, fileSize, bytesUploaded = 0 }: Pick<TrackedFile, 'id' | 'fileSize' | 'bytesUploaded'>): void {
  const upload = running.get(id)
  if (!upload) return
  upload.discarded = true
  if (bytesUploaded < fileSize) upload.controller.abort()
}

export const isUploadDiscarded = (fileId: string): boolean => running.get(fileId)?.discarded === true

export function uploadsEnded(fileIds: readonly string[]): void {
  for (const fileId of fileIds) running.delete(fileId)
  if (running.size === 0) window.removeEventListener('beforeunload', warnBeforeUnload)
}
