import 'server-only'
import { z } from 'zod'
import { UpstreamError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireResourceAccess } from '@/lib/sharing/access'
import { fetchDraftFromBackend } from './draft-backend'
import { decodeTextBytes } from '@/lib/text/decode-text'
import { readConversationDraftBytes } from './draft-file'
import { draftFileType } from './draft-media'

const filingSchema = z.object({
  documentId: z.string().min(1),
  versionId: z.string().min(1),
  contentHash: z.string().min(1),
  state: z.string().min(1),
  kind: z.enum(['', 'revision']).optional(),
})

const factsSchema = z.object({
  version: z.number().int().nonnegative(),
  filed: filingSchema.optional(),
  filed_at_version: z.number().int().nonnegative().optional(),
  previous_version: z.number().int().positive().optional(),
  derived_from: z
    .object({ document_id: z.string().min(1), name: z.string().min(1), content_hash: z.string().min(1).optional() })
    .optional(),
})

export type DraftFilingKind = '' | 'revision'

export interface DraftFiling {
  documentId: string
  versionId: string
  contentHash: string
  state: string
  filedAtVersion: number
  kind: DraftFilingKind
}

function recordedFiling(filed: z.infer<typeof filingSchema> | undefined, filedAtVersion: number | undefined): DraftFiling | null {
  return filed ? { ...filed, kind: filed.kind ?? '', filedAtVersion: filedAtVersion ?? 0 } : null
}

export interface DraftFacts {
  version: number
  filing: DraftFiling | null
  previousVersion: number | null
  derivedFrom: { documentId: string; name: string; contentHash: string | null } | null
}

export async function readDraftFacts(
  session: AuthorizedSession,
  conversationId: string,
  path: string,
): Promise<DraftFacts> {
  await requireResourceAccess(session, 'conversation', conversationId, 'viewer')
  const response = await fetchDraftFromBackend(conversationId, path, { raw: false })
  const parsed = factsSchema.safeParse(await response.json().catch(() => null))
  if (!parsed.success) throw new UpstreamError('Draft preview answered unexpectedly')
  const { version, filed, filed_at_version: filedAt, previous_version: previous, derived_from: derived } = parsed.data
  return {
    version,
    filing: recordedFiling(filed, filedAt),
    previousVersion: previous ?? null,
    derivedFrom: derived
      ? { documentId: derived.document_id, name: derived.name, contentHash: derived.content_hash ?? null }
      : null,
  }
}

const filedSchema = {
  filed: filingSchema.optional().catch(undefined),
  filed_at_version: z.number().int().nonnegative().optional(),
}

const textDraftSchema = z.object({
  path: z.string(),
  content: z.string(),
  version: z.number().int().nonnegative(),
  ...filedSchema,
})

const binaryDraftSchema = z.object({
  path: z.string(),
  encoding: z.literal('base64'),
  bytes: z.number().int().nonnegative(),
  version: z.number().int().nonnegative(),
  ...filedSchema,
})

interface DraftPreviewFacts {
  path: string
  version: number
  bytes: number
  mediaType: string
  filedAtVersion: number | null
  filing: DraftFiling | null
}

export type ConversationDraftPreview =
  | (DraftPreviewFacts & { encoding: 'utf-8'; content: string })
  | (DraftPreviewFacts & { encoding: 'base64'; content?: string })

export async function readConversationDraft(
  session: AuthorizedSession,
  conversationId: string,
  path: string,
): Promise<ConversationDraftPreview> {
  await requireResourceAccess(session, 'conversation', conversationId, 'viewer')
  const response = await fetchDraftFromBackend(conversationId, path, { raw: false })
  const body: unknown = await response.json().catch(() => null)

  const binary = binaryDraftSchema.safeParse(body)
  if (binary.success) {
    const { path: shownPath, bytes, version, filed, filed_at_version: filedAt } = binary.data
    const type = draftFileType(shownPath)
    const shown = {
      path: shownPath,
      encoding: 'base64' as const,
      bytes,
      version,
      mediaType: type.contentType,
      filedAtVersion: filedAt ?? null,
      filing: recordedFiling(filed, filedAt),
    }
    if (type.preview !== 'html') return shown
    const draft = await readConversationDraftBytes(session, conversationId, path)
    return { ...shown, content: decodeTextBytes(draft.bytes).text }
  }
  const text = textDraftSchema.safeParse(body)
  if (!text.success) throw new UpstreamError('Draft preview answered unexpectedly')
  return {
    path: text.data.path,
    encoding: 'utf-8',
    content: text.data.content,
    version: text.data.version,
    bytes: Buffer.byteLength(text.data.content, 'utf8'),
    mediaType: draftFileType(text.data.path).contentType,
    filedAtVersion: text.data.filed_at_version ?? null,
    filing: recordedFiling(text.data.filed, text.data.filed_at_version),
  }
}
