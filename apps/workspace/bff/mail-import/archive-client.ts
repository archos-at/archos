import 'server-only'
import { agentHostFetch } from '@/lib/agent-host-fetch'
import { z } from 'zod'
import { getBackendUrl } from '@/lib/backend-proxy'
import { internalServiceHeaders } from '@/lib/internal-auth'
import { MAIL_ARCHIVE_READ_TIMEOUT_MS } from './config'

const addressSchema = z.object({ name: z.string(), address: z.string() })

const attachmentSchema = z.object({
  index: z.number().int().nonnegative(),
  filename: z.string(),
  content_type: z.string().nullable(),
  size: z.number().int().nonnegative(),
  inline: z.boolean(),
  embedded_message: z.boolean(),
})

const messageSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('unreadable'),
    position: z.number().int().nonnegative(),
    folder_path: z.array(z.string()),
    detail: z.string(),
  }),
  z.object({
    kind: z.literal('other'),
    position: z.number().int().nonnegative(),
    message_class: z.string(),
    folder_path: z.array(z.string()),
  }),
  z.object({
    kind: z.literal('mail'),
    position: z.number().int().nonnegative(),
    message_class: z.string(),
    folder_path: z.array(z.string()),
    subject: z.string(),
    sender: addressSchema.nullable(),
    to: z.array(addressSchema),
    cc: z.array(addressSchema),
    bcc: z.array(addressSchema).default([]),
    sent_at: z.string().nullable(),
    received_at: z.string().nullable(),
    message_id: z.string().nullable(),
    in_reply_to: z.string().nullable().default(null),
    references: z.string().nullable().default(null),
    conversation_index: z.string().nullable().default(null),
    body: z.object({ text: z.string(), source: z.string(), truncated: z.boolean() }),
    attachments: z.array(attachmentSchema),
  }),
])

const pageSchema = z.object({
  total: z.number().int().nonnegative(),
  next_position: z.number().int().nonnegative().nullable(),
  messages: z.array(messageSchema),
})

export type ArchiveItem = z.infer<typeof messageSchema>
export type ArchiveMail = Extract<ArchiveItem, { kind: 'mail' }>
export type ArchiveAttachment = z.infer<typeof attachmentSchema>
export type ArchivePage = z.infer<typeof pageSchema>

export interface ArchiveRef {
  organizationId: string
  parts: string[]
  partSize: number
  size: number
}

export class UnreadableArchiveError extends Error {
  constructor(detail: string) {
    super(`The archive could not be read: ${detail}`)
    this.name = 'UnreadableArchiveError'
  }
}

export class ArchiveMissingError extends Error {
  constructor() {
    super('A part of the archive is missing from storage')
    this.name = 'ArchiveMissingError'
  }
}

export class AttachmentUnreadableError extends Error {
  constructor() {
    super('The attachment could not be read from the archive')
    this.name = 'AttachmentUnreadableError'
  }
}

export class AttachmentTooLargeError extends Error {
  constructor() {
    super('The attachment is too large to import')
    this.name = 'AttachmentTooLargeError'
  }
}

export async function readArchivePage(archive: ArchiveRef, start: number, limit: number): Promise<ArchivePage> {
  const response = await post('/v1/mail-archive/messages', { archive: onWire(archive), start, limit })
  return pageSchema.parse(await response.json())
}

export async function readArchiveAttachment(archive: ArchiveRef, position: number, index: number): Promise<Uint8Array> {
  const response = await post('/v1/mail-archive/attachment', { archive: onWire(archive), position, index })
  return new Uint8Array(await response.arrayBuffer())
}

function onWire(archive: ArchiveRef) {
  return { organization_id: archive.organizationId, parts: archive.parts, part_size: archive.partSize, size: archive.size }
}

async function post(path: string, body: unknown): Promise<Response> {
  const response = await agentHostFetch(`${getBackendUrl()}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...internalServiceHeaders(getBackendUrl()),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(MAIL_ARCHIVE_READ_TIMEOUT_MS),
  })
  if (response.ok) return response
  const detail = await response.text().catch(() => '')
  if (response.status === 422) throw new UnreadableArchiveError(detailOf(detail))
  if (response.status === 410) throw new ArchiveMissingError()
  if (response.status === 413) throw new AttachmentTooLargeError()
  if (response.status === 409) throw new AttachmentUnreadableError()
  throw new Error(`the archive reader answered ${response.status} on ${path}: ${detailOf(detail)}`)
}

function detailOf(body: string): string {
  try {
    const parsed = JSON.parse(body) as { detail?: unknown }
    return typeof parsed.detail === 'string' ? parsed.detail : body.slice(0, 200)
  } catch {
    return body.slice(0, 200)
  }
}
