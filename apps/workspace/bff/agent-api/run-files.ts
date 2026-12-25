import 'server-only'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { ApiError } from '@/lib/api/errors'
import { mimeTypeForFileName } from '@/shared/config/file-upload'

const MiB = 1024 * 1024

export const MAX_RUN_FILE_BYTES = 50 * MiB

/** A script reads a file whole, and the sandbox cannot carry 32 MiB across at once; the runner holds the same number. */
export const MAX_ONE_FILE_BYTES = 30 * MiB

export const RUN_FILE_LIMITS_WORDS = `at most ${MAX_ONE_FILE_BYTES / MiB} MiB a file and ${MAX_RUN_FILE_BYTES / MiB} MiB of files per run`

const CHUNK_BYTES = MiB

const RUN_FILES_META_KEY = 'workspace/run-files'

const OCTET_STREAM = 'application/octet-stream'

export const RUN_FILES_IN_A_SCRIPT =
  'In a script-run script a call that answers a file or a picture writes it under /workspace and resolves with ' +
  '`files: [{ path, name, mimeType, size }]` (read one with `readFile` of node:fs/promises), a document’s file as stored; a ' +
  'picture is seen only when the script returns its `path`.'

export interface RunFile {
  name: string
  mimeType: string
  size: number | null
  stream: ReadableStream<Uint8Array>
  admitted?: number
}

export interface SentFile {
  name: string
  mimeType: string
  size: number
}

const MEDIA_TYPES_BEYOND_UPLOADS: Readonly<Record<string, string>> = {
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.zip': 'application/zip',
  '.xml': 'application/xml',
}

export function mediaTypeOfRunFile(path: string): string {
  const dot = path.lastIndexOf('.')
  const extension = dot < 0 ? '' : path.slice(dot).toLowerCase()
  return mimeTypeForFileName(path) || MEDIA_TYPES_BEYOND_UPLOADS[extension] || OCTET_STREAM
}

const EXTENSIONS: Readonly<Record<string, string>> = { 'image/jpeg': 'jpg', 'application/pdf': 'pdf' }

const extensionOf = (mimeType: string): string => EXTENSIONS[mimeType] ?? /^[a-z]+\/([a-z0-9]+)$/.exec(mimeType)?.[1] ?? 'bin'

export function runFile(
  stem: string,
  filename: string | undefined,
  mimeType: string,
  size: number | null,
  stream: ReadableStream<Uint8Array>,
  admitted?: number,
): RunFile {
  const name = filename || `${stem}.${extensionOf(mimeType)}`
  return { name, mimeType: mimeType === OCTET_STREAM ? mediaTypeOfRunFile(name) : mimeType, size, stream, admitted }
}

export function withRunFiles(result: CallToolResult, files: readonly RunFile[]): CallToolResult {
  return { ...result, _meta: { ...result._meta, [RUN_FILES_META_KEY]: files } }
}

function fileOfBase64(stem: string, filename: string | undefined, mimeType: string, base64: string): RunFile {
  const bytes = Buffer.from(base64, 'base64')
  return runFile(stem, filename, mimeType, bytes.byteLength, new Blob([bytes]).stream())
}

export function runFilesOf(result: CallToolResult): RunFile[] {
  const streamed = result._meta?.[RUN_FILES_META_KEY]
  const attached = (result.content ?? []).flatMap((block, index) => {
    if (block.type === 'image') return [fileOfBase64(`picture-${index + 1}`, undefined, block.mimeType, block.data)]
    if (block.type !== 'resource' || !('blob' in block.resource)) return []
    const { uri, blob, mimeType } = block.resource
    return [fileOfBase64('file', uri.split('/').pop(), mimeType ?? OCTET_STREAM, blob)]
  })
  return [...(Array.isArray(streamed) ? (streamed as RunFile[]) : []), ...attached]
}

const inMiB = (bytes: number): string => `${(bytes / MiB).toFixed(1)} MiB`

const TOO_LARGE_FOR_THE_PERSON = 'For a larger one, document-get `view: download` gives the person a link.'

export class FileAllowance {
  left = MAX_RUN_FILE_BYTES

  take(name: string, size: number, already = 0): void {
    if (size > MAX_ONE_FILE_BYTES) {
      throw new ApiError(
        413,
        'FILE_TOO_LARGE',
        `"${name}" is ${inMiB(size)} or more, and a script reads one file of at most ${inMiB(MAX_ONE_FILE_BYTES)}. ${TOO_LARGE_FOR_THE_PERSON}`,
      )
    }
    const more = size - already
    if (more > this.left) {
      throw new ApiError(
        413,
        'FILE_TOO_LARGE',
        `"${name}" is ${inMiB(size)} or more and does not fit: a run reads at most ${inMiB(MAX_RUN_FILE_BYTES)} of files, ` +
          `over all its calls. Read fewer or smaller files per run. ${TOO_LARGE_FOR_THE_PERSON}`,
      )
    }
    this.left -= Math.max(0, more)
  }
}

async function sendOne(file: RunFile, header: Buffer, allowance: FileAllowance, send: (frame: Buffer) => Promise<void>): Promise<SentFile> {
  let taken = file.admitted ?? 0
  const take = (size: number) => {
    if (size <= taken) return
    allowance.take(file.name, size, taken)
    taken = size
  }
  // Before the first await, so calls side by side cannot all fit into the same room.
  take(file.size ?? 0)
  const reader = file.stream.getReader()
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return { name: file.name, mimeType: file.mimeType, size }
    size += value.byteLength
    take(size)
    for (let at = 0; at < value.byteLength; at += CHUNK_BYTES) {
      await send(Buffer.concat([header, value.subarray(at, at + CHUNK_BYTES)]))
    }
  }
}

/** A frame is the call’s id (4 bytes), the file’s place in its answer (2 bytes), then bytes of the file. */
export async function sendRunFiles(
  callId: number,
  files: readonly RunFile[],
  allowance: FileAllowance,
  send: (frame: Buffer) => Promise<void>,
): Promise<{ files: SentFile[] } | { error: string }> {
  const sent: SentFile[] = []
  try {
    for (const [index, file] of files.entries()) {
      const header = Buffer.alloc(6)
      header.writeUInt32BE(callId, 0)
      header.writeUInt16BE(index, 4)
      sent.push(await sendOne(file, header, allowance, send))
    }
    return { files: sent }
  } catch (error) {
    if (error instanceof ApiError) return { error: error.message }
    console.error('[mcp] script-run could not hand a file to the run', error)
    return { error: 'The file could not be read from the file store.' }
  } finally {
    for (const file of files) void file.stream.cancel().catch(() => undefined)
  }
}
