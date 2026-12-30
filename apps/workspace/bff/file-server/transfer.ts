import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { answered } from '@/lib/documents/file-answers'
import { recordServerFileAccess } from '@/lib/download-log/service'
import { files } from '@/lib/files/client'
import { mimeTypeForFileName } from '@/shared/config/file-upload'
import { requestBodyLimitBytes } from '@/shared/config/request-body-limit'
import { forgetSent } from './ask'
import { damagedOnTheWay, notSent, onlyAFile, unknownPlace } from './errors'
import { askIn, followingFolders } from './follow-folder'
import { joined, lastNameOf, mountPath, placeOf, type MountPlace } from './mount'
import { asLogged, requireReachable, type Mounted } from './reach'

const LONGEST_MS = 10 * 60_000
const UNKNOWN_TYPE = 'application/octet-stream'

export interface ServerFile {
  name: string
  mimeType: string
  size: number
  modified: string
  stream: ReadableStream<Uint8Array>
}

export interface SentFile {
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
  const { result: told, sent } = await askIn(
    session,
    mounted,
    { tool: 'send', arguments: { path: below, max_bytes: maxBytes }, timeoutMs: LONGEST_MS },
    signal
  )
  try {
    if (told.problem) throw notSent(path, told.problem, maxBytes)
    if (told.size === 0) throw notSent(path, 'empty', maxBytes)
    if (!told.sha256 || !sent.fileId || sent.fileSha256 !== told.sha256) throw damagedOnTheWay(path)
    const name = lastNameOf(told.path)
    return {
      fileId: sent.fileId,
      name,
      mimeType: mimeTypeForFileName(name) || UNKNOWN_TYPE,
      folderPath: joined(mounted.folder, told.path),
      size: sent.fileSize ?? 0,
      sha256: told.sha256,
      modified: told.modified ?? new Date().toISOString(),
    }
  } catch (error) {
    await forgetSent(session, sent.fileId)
    throw error
  }
}

async function fetchFrom(session: AuthorizedSession, projectId: string, path: string, signal?: AbortSignal): Promise<{ place: MountPlace<Mounted>; sent: SentFile }> {
  const { result } = await followingFolders(session, projectId, async (mounted) => {
    const place = fileAt(path, mounted)
    return { place, sent: await fetchFile(session, place, requestBodyLimitBytes(), signal) }
  })
  return result
}

async function orForget<T>(session: AuthorizedSession, fileId: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    await forgetSent(session, fileId)
    throw error
  }
}

/** Stages the bytes so that anything that takes a `stagedFileId` can use them. */
export async function stageServerFile(session: AuthorizedSession, projectId: string, path: string, signal?: AbortSignal): Promise<{ stagedFileId: string; name: string }> {
  const { place, sent } = await fetchFrom(session, projectId, path, signal)
  const { fileId, name } = sent
  await orForget(session, fileId, () => recordServerFileAccess(session, [asLogged(place)], 'preview'))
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

export async function readServerFile(session: AuthorizedSession, projectId: string, path: string, signal?: AbortSignal, as: 'download' | 'pdf' = 'download'): Promise<ServerFile> {
  const { place, sent } = await fetchFrom(session, projectId, path, signal)
  const { fileId, name, mimeType, size, modified } = sent
  const bytes = await orForget(session, fileId, async () => {
    await (as === 'pdf' ? recordServerFileAccess(session, [asLogged(place)], 'pdf') : recordServerFileAccess(session, [asLogged(place)], 'download'))
    return answered(files.bytes(session.organizationId, fileId))
  })
  return { name, mimeType, size, modified, stream: thenForget(bytes.body ?? new Blob([]).stream(), () => forgetSent(session, fileId)) }
}
