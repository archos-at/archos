import 'server-only'

import { basename } from 'node:path'
import type { CallToolResult } from '@modelcontextprotocol/server'
import type { AgentPrincipal } from './principal'
import { mediaTypeOfRunFile } from './run-files'
import { linkRunFile } from './script-run-link'
import { SCRIPT_RUN } from './script-run-offer'

export const MAX_INLINE_FILE_BYTES = 4 * 1024 * 1024
export const MAX_SHOWN_PICTURES = 6

const INLINE_MIB = MAX_INLINE_FILE_BYTES / (1024 * 1024)

export interface RunnerFile {
  path: string
  base64: string
  size: number
  /** A picture a call answered that the script only returned: shown if there is room, never kept. */
  fetched?: true
  /** What the call that answered it declared; a file the script wrote is what its name says. */
  mimeType?: string
}

const WORKSPACE_PREFIX = /^\/?workspace\//

function resourceUriOf(path: string): string {
  const segments = path.replace(WORKSPACE_PREFIX, '').split('/').filter(Boolean)
  return `workspace://${SCRIPT_RUN}/${segments.map(encodeURIComponent).join('/')}`
}

export interface HandedFile {
  path: string
  size: number
  mimeType: string
  resource?: string
  link?: string
  expiresAt?: string
  stagedFileId?: string
  notReturned?: string
  shown?: true
  fetched?: true
  notShown?: true
  incomplete?: true
}

type FileBlock = NonNullable<CallToolResult['content']>[number]

const bytesOf = (...values: number[]): Buffer => Buffer.from(values)
const startsWith = (bytes: Buffer, head: Buffer): boolean => bytes.subarray(0, head.length).equals(head)
const endsWith = (bytes: Buffer, tail: Buffer): boolean => bytes.subarray(-tail.length).equals(tail)

const PNG_HEAD = bytesOf(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
const PNG_END = bytesOf(0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82)
const JPEG_HEAD = bytesOf(0xff, 0xd8, 0xff)
const GIF_END = bytesOf(0x3b)

function wholeJpeg(bytes: Buffer): boolean {
  let scanned = false
  let at = 2
  while (at + 1 < bytes.length) {
    const marker = bytes[at] === 0xff ? bytes[at + 1]! : 0xff
    if (marker === 0xd9) return scanned
    if (marker === 0xff) at += 1
    else if (marker <= 0x01 || (marker >= 0xd0 && marker <= 0xd7)) at += 2
    else if (at + 3 >= bytes.length) return false
    else {
      at += 2 + bytes.readUInt16BE(at + 2)
      scanned ||= marker === 0xda
    }
  }
  return false
}

/** The image types a model reads as a picture, each whole only with its beginning and its end; a name makes no picture. */
const WHOLE: Readonly<Record<string, (bytes: Buffer) => boolean>> = {
  'image/png': (bytes) => startsWith(bytes, PNG_HEAD) && endsWith(bytes, PNG_END),
  'image/jpeg': (bytes) => startsWith(bytes, JPEG_HEAD) && wholeJpeg(bytes),
  'image/gif': (bytes) => /^GIF8[79]a/.test(bytes.toString('latin1', 0, 6)) && endsWith(bytes, GIF_END),
  'image/webp': (bytes) => /^RIFF[\s\S]{4}WEBP/.test(bytes.toString('latin1', 0, 12)) && bytes.readUInt32LE(4) + 8 <= bytes.length,
}

export const isShownKind = (mimeType: string): boolean => mimeType in WHOLE

export async function handOver(principal: AgentPrincipal, files: readonly RunnerFile[]): Promise<{ handed: HandedFile[]; blocks: FileBlock[] }> {
  let budget = MAX_INLINE_FILE_BYTES
  let pictures = 0
  const handed: HandedFile[] = []
  const blocks: FileBlock[] = []
  for (const file of [...files.filter((each) => !each.fetched), ...files.filter((each) => each.fetched)]) {
    const mimeType = file.mimeType ?? mediaTypeOfRunFile(file.path)
    const fits = file.base64.length <= budget
    const picture = fits && WHOLE[mimeType]?.(Buffer.from(file.base64, 'base64')) === true
    const broken = fits && isShownKind(mimeType) && !picture
    const shown = { path: file.path, size: file.size, mimeType, ...(file.fetched ? { fetched: true as const } : {}), ...(broken ? { incomplete: true as const } : {}) }
    if (file.fetched && (!fits || (picture && pictures >= MAX_SHOWN_PICTURES))) {
      handed.push({ ...shown, notShown: true })
      continue
    }
    const kept = async () => (file.fetched ? {} : await lookableHandle(principal, file, shown.mimeType))
    if (fits) {
      budget -= file.base64.length
      if (picture && pictures < MAX_SHOWN_PICTURES) {
        pictures += 1
        handed.push({ ...shown, shown: true, ...(await kept()) })
        blocks.push({ type: 'image', data: file.base64, mimeType: shown.mimeType })
        continue
      }
      const uri = resourceUriOf(file.path)
      handed.push({ ...shown, resource: uri, ...(await kept()) })
      blocks.push({ type: 'resource', resource: { uri, mimeType: shown.mimeType, blob: file.base64 } })
      continue
    }
    const name = basename(file.path) || 'file'
    const answer = await linkRunFile(principal, { name, bytes: Buffer.from(file.base64, 'base64'), mimeType: shown.mimeType })
    if ('refused' in answer) {
      handed.push({ ...shown, notReturned: answer.refused })
      continue
    }
    const { url, expiresAt, stagedFileId } = answer.linked
    handed.push({ ...shown, link: url, expiresAt, stagedFileId })
    blocks.push({
      type: 'resource_link',
      uri: url,
      name,
      mimeType: shown.mimeType,
      description: `Download link, valid until ${expiresAt}. To keep it in a project: document-upload \`as: file\` with fields.stagedFileId ${stagedFileId}.`,
    })
  }
  return { handed, blocks }
}

const LOOKABLE: ReadonlySet<string> = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
])

async function lookableHandle(principal: AgentPrincipal, file: RunnerFile, mimeType: string): Promise<{ stagedFileId?: string }> {
  if (!LOOKABLE.has(mimeType)) return {}
  const answer = await linkRunFile(principal, { name: basename(file.path) || 'file', bytes: Buffer.from(file.base64, 'base64'), mimeType })
  return 'linked' in answer ? { stagedFileId: answer.linked.stagedFileId } : {}
}

const lookLine = (file: HandedFile): string =>
  file.stagedFileId ? `; look at its pages with document-look \`run_file: ${file.stagedFileId}\`` : ''

export function fileLine(file: HandedFile): string {
  if (file.notShown) return `${file.path} (${file.size} bytes, ${file.mimeType}): not shown, this result has no more room for pictures; call that operation on its own to see it`
  if (file.shown) return `${file.path} (${file.size} bytes, ${file.mimeType}): attached below as a picture${lookLine(file)}`
  if (file.resource) return `${file.path} (${file.size} bytes, ${file.mimeType}): attached as ${file.resource}${file.incomplete ? '; not a complete picture, so not shown' : ''}${lookLine(file)}`
  if (file.link) return `${file.path} (${file.size} bytes, ${file.mimeType}): over the ${INLINE_MIB} MiB a result carries, so linked until ${file.expiresAt}; stagedFileId ${file.stagedFileId}${lookLine(file)}`
  return `${file.path} (${file.size} bytes): not returned (${file.notReturned})`
}

export const NOT_RETURNED_NOTE =
  'To get a file not returned: file it from the script with document-upload `as: file` ' +
  '(`files: [{ name, mimeType, contentBase64 }]` and where it goes), then call document-get `view: download` for a link.'

export interface AnsweredPictures {
  shownKind: number
  otherKind: number
}

export function pictureNote({ shownKind, otherKind }: AnsweredPictures, handed: readonly HandedFile[]): string[] {
  const unreturned = shownKind - handed.filter((file) => file.fetched).length
  const notes: string[] = []
  if (unreturned > 0) {
    notes.push(
      `${unreturned} picture${unreturned === 1 ? ' a call answered is' : 's the calls answered are'} not shown to you. ` +
        `Return the call's \`files\` (or their \`path\`) from the script to see up to ${MAX_SHOWN_PICTURES} of them, or call that operation on its own.`,
    )
  }
  if (otherKind > 0) {
    notes.push(`${otherKind} image file${otherKind === 1 ? ' a call answered is' : 's the calls answered are'} of a kind a script never shows as a picture (only PNG, JPEG, GIF and WebP are).`)
  }
  return notes
}
