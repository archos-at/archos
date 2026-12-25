import 'server-only'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { mimeTypeForFileName } from '@/shared/config/file-upload'

const MiB = 1024 * 1024

/** What one run reads from the workspace, over all its calls; the runner holds the same number. */
export const MAX_RUN_FILE_BYTES = 50 * MiB

const CHUNK_BYTES = MiB

const RUN_FILES_META_KEY = 'workspace/run-files'

const OCTET_STREAM = 'application/octet-stream'

export const RUN_FILES_IN_A_SCRIPT =
  'In a script-run script a call that answers a file or a picture writes it under /workspace and resolves with ' +
  '`files: [{ path, name, mimeType, size }]` (read one with node:fs), a document’s file as stored.'

export interface RunFile {
  name: string
  mimeType: string
  size: number | null
  stream: ReadableStream<Uint8Array>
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
): RunFile {
  const name = filename || `${stem}.${extensionOf(mimeType)}`
  return { name, mimeType: mimeType === OCTET_STREAM ? mediaTypeOfRunFile(name) : mimeType, size, stream }
}

export function withRunFiles(result: CallToolResult, files: readonly RunFile[]): CallToolResult {
  return { ...result, _meta: { ...result._meta, [RUN_FILES_META_KEY]: files } }
}

function fileOfBase64(stem: string, filename: string | undefined, mimeType: string, base64: string): RunFile {
  const bytes = Buffer.from(base64, 'base64')
  return runFile(stem, filename, mimeType, bytes.byteLength, new Blob([bytes]).stream())
}

/** Every file a call answered: the streamed one, and the pictures and attached bytes that are content only. */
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

export interface FileAllowance {
  left: number
}

class OverAllowance extends Error {}

const inMiB = (bytes: number): string => `${(bytes / MiB).toFixed(1)} MiB`

function overAllowance(name: string, size: number | null): string {
  return (
    `"${name}"${size === null ? '' : ` is ${inMiB(size)} and`} does not fit: a run reads at most ${inMiB(MAX_RUN_FILE_BYTES)} ` +
    'of files, over all its calls. Read fewer or smaller files per run; for a larger one, document-get `view: download` ' +
    'gives the person a link.'
  )
}

async function sendOne(file: RunFile, header: Buffer, allowance: FileAllowance, send: (frame: Buffer) => Promise<void>): Promise<SentFile> {
  if (file.size !== null && file.size > allowance.left) throw new OverAllowance(overAllowance(file.name, file.size))
  const reader = file.stream.getReader()
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return { name: file.name, mimeType: file.mimeType, size }
    if (value.byteLength > allowance.left) throw new OverAllowance(overAllowance(file.name, file.size))
    allowance.left -= value.byteLength
    size += value.byteLength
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
    if (error instanceof OverAllowance) return { error: error.message }
    console.error('[mcp] script-run could not hand a file to the run', error)
    return { error: 'The file could not be read from the file store.' }
  } finally {
    for (const file of files) void file.stream.cancel().catch(() => undefined)
  }
}
