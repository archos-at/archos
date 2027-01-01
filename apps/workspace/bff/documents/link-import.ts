import 'server-only'
import { posix } from 'node:path'
import { ApiError } from '@/lib/api/api-error'
import type { AuthorizedSession } from '@/lib/auth/types'
import { openOutbound } from '@/lib/connectors/outbound'
import { BaseUrlRefused } from '@/lib/llm-credentials/base-url'
import { mimeTypeForFileName, uploadExtensionOf } from '@/shared/config/file-upload'
import { unzipNamed } from '@/shared/utils/unzip-named'
import type { LinkImportAnswer, LinkImportFailed, LinkImportFiled, LinkImportRequest } from './link-import-wire'
import { uploadDocument } from './shelf-upload'

const MAX_FILE_BYTES = 100 * 1024 * 1024
const MAX_UNPACKED_BYTES = 200 * 1024 * 1024
const MAX_UNPACKED_FILES = 60
const FETCH_TIMEOUT_MS = 60_000
const SIDE_BY_SIDE = 3

type Fetch = ReturnType<typeof openOutbound>['fetch']

export class LinkUnreadable extends Error {}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

function nameInHeader(disposition: string | null): string | null {
  const extended = /filename\*\s*=\s*(?:UTF-8|ISO-8859-1)?'[^']*'([^;]+)/i.exec(disposition ?? '')?.[1]
  const plain = /filename\s*=\s*(?:"([^"]+)"|([^;]+))/i.exec(disposition ?? '')
  const name = extended ? decoded(extended.trim()) : (plain?.[1] ?? plain?.[2])?.trim()
  return name || null
}

function plainName(name: string): string {
  return posix.basename(name.replaceAll('\\', '/')).replace(/\p{Cc}/gu, '').trim().slice(-255)
}

export function linkedFileName(url: string, disposition: string | null, wanted?: string): string {
  const given = plainName(nameInHeader(disposition) ?? decoded(new URL(url).pathname))
  if (!wanted) return given
  const name = plainName(wanted)
  return uploadExtensionOf(name) ? name : `${name}${uploadExtensionOf(given)}`
}

function reasonOf(error: unknown): string {
  if (error instanceof LinkUnreadable || error instanceof ApiError) return error.message
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    if (cause instanceof BaseUrlRefused) return 'The address is not on the public web'
    if (cause.name === 'TimeoutError') return 'The server did not answer in time'
    if ('code' in cause && cause.code === 'UND_ERR_RES_EXCEEDED_MAX_SIZE') return `The file is larger than ${MAX_FILE_BYTES / (1024 * 1024)} MB`
  }
  return 'The file could not be fetched'
}

const ENDING_OF: Readonly<Record<string, string>> = { 'application/pdf': '.pdf', 'application/zip': '.zip', 'application/x-zip-compressed': '.zip' }

const isWebPage = (type: string | null) => /^(text\/html|application\/xhtml\+xml)\b/i.test(type ?? '')

export async function fetchLinkedFile(fetchPublic: Fetch, { url, name }: LinkImportRequest['links'][number]): Promise<File> {
  const answer = await fetchPublic(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  if (answer.status === 401 || answer.status === 403) throw new LinkUnreadable('The server asks for a sign-in; a person has to download this file')
  if (!answer.ok) throw new LinkUnreadable(`The server answered ${answer.status}`)
  if (isWebPage(answer.headers.get('content-type'))) {
    await answer.body?.cancel()
    throw new LinkUnreadable('The address leads to a web page, often a sign-in, and not to a file')
  }
  const media = (answer.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  const named = linkedFileName(answer.url || url, answer.headers.get('content-disposition'), name)
  const filename = uploadExtensionOf(named) ? named : `${named}${ENDING_OF[media] ?? ''}`
  return new File([await answer.arrayBuffer()], filename, { type: mimeTypeForFileName(filename) })
}

export async function filesWithin(file: File): Promise<File[]> {
  if (uploadExtensionOf(file.name) !== '.zip') return [file]
  let bytesLeft = MAX_UNPACKED_BYTES
  let filesLeft = MAX_UNPACKED_FILES
  const members = unzipNamed(new Uint8Array(await file.arrayBuffer()), ({ name, originalSize }) => {
    if (name.endsWith('/') || /(^|\/)(__MACOSX\/|\.)/.test(name)) return false
    bytesLeft -= originalSize
    filesLeft -= 1
    if (bytesLeft < 0 || filesLeft < 0) throw new LinkUnreadable(`The archive holds more than ${MAX_UNPACKED_FILES} files or ${MAX_UNPACKED_BYTES / (1024 * 1024)} MB`)
    return true
  })
  return members.map(({ name, bytes }) => {
    const filename = plainName(name)
    return new File([bytes as BlobPart], filename, { type: mimeTypeForFileName(filename) })
  })
}

export async function importLinkedFiles(
  session: AuthorizedSession,
  projectId: string,
  { links, folderId, onConflict }: LinkImportRequest,
  request: Request,
): Promise<LinkImportAnswer> {
  const outbound = openOutbound({ maxAnswerBytes: MAX_FILE_BYTES })
  const filed: LinkImportFiled[][] = links.map(() => [])
  const failed: LinkImportFailed[][] = links.map(() => [])

  const fileOne = async (at: number, file: File) => {
    const { url } = links[at]
    try {
      const { documentId, filename } = await uploadDocument(
        session,
        { projectId, file, folderId: folderId ?? null, onConflict: onConflict ?? 'refuse' },
        request,
      )
      filed[at].push({ url, documentId, filename })
    } catch (error) {
      failed[at].push({ url, filename: file.name, reason: reasonOf(error) })
    }
  }

  const importOne = async (at: number) => {
    try {
      const files = await filesWithin(await fetchLinkedFile(outbound.fetch, links[at]))
      for (const file of files) await fileOne(at, file)
    } catch (error) {
      failed[at].push({ url: links[at].url, reason: reasonOf(error) })
    }
  }

  const waiting = [...links.keys()]
  try {
    await Promise.all(
      Array.from({ length: SIDE_BY_SIDE }, async () => {
        for (let at = waiting.shift(); at !== undefined; at = waiting.shift()) await importOne(at)
      }),
    )
  } finally {
    await outbound.close()
  }
  return { filed: filed.flat(), failed: failed.flat() }
}
