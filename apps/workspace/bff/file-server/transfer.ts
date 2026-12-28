import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { answered } from '@/lib/documents/file-answers'
import { files } from '@/lib/files/client'
import { mimeTypeForFileName } from '@/shared/config/file-upload'
import { requestBodyLimitBytes } from '@/shared/config/request-body-limit'
import { ask, forgetSent } from './ask'
import { damagedOnTheWay, notSent, onlyAFile, refusedFile, unknownPlace } from './errors'
import { joined, lastNameOf, mountPath, placeOf, type MountPlace } from './mount'
import { requireMounted, requireReachable, type Mounted } from './reach'
import type { ServerFile } from './service'

const LONGEST_MS = 10 * 60_000
const UNKNOWN_TYPE = 'application/octet-stream'

export interface SentFile {
  /** The staged upload that holds the bytes. */
  fileId: string
  name: string
  mimeType: string
  /** Where it lies on the server, as its disk spells it. */
  folderPath: string
  size: number
  sha256: string
  modified: string
}

export function fileAt(path: string, mounted: readonly Mounted[]): MountPlace<Mounted> {
  const place = placeOf(path, mounted)
  if (place === null) throw unknownPlace(path, mounted.map(({ name }) => name))
  if (place === 'root' || place.below === '') throw onlyAFile(path)
  return place
}

/** Has the server send one file. It lies among the asker’s staged uploads until it is filed, looked at or forgotten. */
export async function fetchFile(session: AuthorizedSession, { mounted, below }: MountPlace<Mounted>, maxBytes: number, signal?: AbortSignal): Promise<SentFile> {
  requireReachable(mounted)
  const path = mountPath(mounted.name, below)
  const { result, files: sent } = await ask(
    session,
    mounted.server,
    { tool: 'send', arguments: { folder: mounted.folder, files: [{ path: below, index: 0 }], max_bytes: maxBytes }, files: [{ index: 0, direction: 'upload' }], timeoutMs: LONGEST_MS },
    signal
  )
  const [told] = result.files
  const [arrived] = sent
  try {
    if (arrived?.refused) throw refusedFile(arrived.refused, maxBytes)
    if (told?.problem) throw notSent(path, told.problem, maxBytes)
    if (told?.size === 0) throw notSent(path, 'empty', maxBytes)
    if (!told?.sha256 || !arrived?.fileId || arrived.sha256 !== told.sha256) throw damagedOnTheWay(path)
    const name = lastNameOf(told.path)
    return {
      fileId: arrived.fileId,
      name,
      mimeType: mimeTypeForFileName(name) || UNKNOWN_TYPE,
      folderPath: joined(mounted.folder, told.path),
      size: arrived.size ?? 0,
      sha256: arrived.sha256,
      modified: told.modified ?? new Date().toISOString(),
    }
  } catch (error) {
    await forgetSent(session, sent)
    throw error
  }
}

export async function stage(session: AuthorizedSession, projectId: string, path: string, signal?: AbortSignal): Promise<{ stagedFileId: string; name: string }> {
  const { fileId, name } = await fetchFile(session, fileAt(path, await requireMounted(session, projectId)), requestBodyLimitBytes(), signal)
  return { stagedFileId: fileId, name }
}

function thenForget(source: ReadableStream<Uint8Array>, forget: () => Promise<unknown>): ReadableStream<Uint8Array> {
  const reader = source.getReader()
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read()
        if (!done) return controller.enqueue(value)
        await forget()
        controller.close()
      } catch (error) {
        await forget()
        controller.error(error)
      }
    },
    async cancel(reason) {
      await reader.cancel(reason).catch(() => undefined)
      await forget()
    },
  })
}

export async function readThrough(session: AuthorizedSession, projectId: string, path: string, signal?: AbortSignal): Promise<ServerFile> {
  const sent = await fetchFile(session, fileAt(path, await requireMounted(session, projectId)), requestBodyLimitBytes(), signal)
  const forget = () => forgetSent(session, [{ direction: 'upload', fileId: sent.fileId }])
  const bytes = await answered(files.bytes(session.organizationId, sent.fileId)).catch(async (error: unknown) => {
    await forget()
    throw error
  })
  const body = bytes.body ?? new Blob([]).stream()
  return { name: sent.name, mimeType: sent.mimeType, size: sent.size, modified: sent.modified, stream: thenForget(body, forget) }
}
