import { encodeCitations, type PersistedCitations, type StoredCitationSource } from '@/features/chat/lib/citations'
import { citationFromWire } from '@/features/chat/lib/wire-citation'
import type { WireCitationSource } from '@/features/chat/types'
import { PROVENANCE_WIRE_KEYS, sanitizeProvenance, type MessageProvenance } from './message-provenance'
import { sanitizeAnswerMeta } from './message-answer-meta'
import { sanitizeFindings } from './message-findings'
import { sanitizePromptDetail } from './message-prompt'

const BACKEND_ANSWER_KEYS: readonly string[] = [
  ...Object.values(PROVENANCE_WIRE_KEYS),
  'sources',
  'read_sources',
  'licensed_text',
  'answer_meta',
  'findings',
  'claim_stamps',
  'pending_interaction',
]

const MAX_SOURCES = 200

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const PLACED_BY = ['url', 'file_name', 'document_id', 'citation_key', 'title']
const IDENTIFYING = ['url', 'fileName', 'documentId', 'citationKey', 'title', 'content'] as const

export function encodeBackendSources(input: unknown): PersistedCitations | undefined {
  if (!Array.isArray(input)) return undefined
  const citations = input
    .slice(0, MAX_SOURCES)
    .filter(isRecord)
    .map((wire) =>
      citationFromWire(wire as WireCitationSource, {
        isCited: typeof wire.is_cited === 'boolean' ? wire.is_cited : undefined,
      })
    )
    .filter((citation) => IDENTIFYING.some((field) => citation[field]))
  return encodeCitations(citations)
}

const READ_SOURCE_KEYS = [
  'document_id',
  'stored_document_id',
  'citation_key',
  'file_name',
  'page',
  'collection',
  'shelf',
  'kind',
  'lane',
  'lane_label',
  'title',
  'url',
  'project',
] as const satisfies readonly (keyof StoredCitationSource)[]

/** A source that was read and not cited keeps where it stands, never what it says. */
export function encodeBackendReadSources(input: unknown): PersistedCitations | undefined {
  const stored = encodeBackendSources(input)
  if (!stored) return undefined
  const sources = stored.sources
    .map((source) => Object.fromEntries(READ_SOURCE_KEYS.filter((key) => key in source).map((key) => [key, source[key]])))
    .filter((source) => PLACED_BY.some((key) => key in source))
  return sources.length > 0 ? { ...stored, sources } : undefined
}

export function provenanceFromBackendMetadata(
  metadata: Record<string, unknown>
): MessageProvenance | null {
  const candidate = Object.fromEntries(
    Object.entries(PROVENANCE_WIRE_KEYS).map(([field, key]) => [field, metadata[key]])
  )
  return sanitizeProvenance(candidate)
}

export function normalizeAgentAnswerMetadata(
  metadata: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  if (!metadata) return metadata

  const hasBackendKeys = BACKEND_ANSWER_KEYS.some((key) => metadata[key] !== undefined)
  if (!hasBackendKeys) return metadata

  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(metadata)) {
    if (BACKEND_ANSWER_KEYS.includes(key)) continue
    out[key] = value
  }

  if (out.citations === undefined) {
    const citations = encodeBackendSources(metadata.sources)
    if (citations) out.citations = citations
  }

  if (out.readSources === undefined) {
    const readSources = encodeBackendReadSources(metadata.read_sources)
    if (readSources) out.readSources = readSources
  }

  if (out.provenance === undefined) {
    const provenance = provenanceFromBackendMetadata(metadata)
    if (provenance) out.provenance = provenance
  }

  if (out.answerMeta === undefined) {
    const answerMeta = sanitizeAnswerMeta(metadata.answer_meta)
    if (answerMeta) out.answerMeta = answerMeta
  }
  if (out.findings === undefined) {
    const findings = sanitizeFindings(metadata.findings)
    if (findings) out.findings = findings
  }
  if (out.prompt === undefined) {
    const prompt = promptFromPendingInteraction(metadata.pending_interaction)
    if (prompt) out.prompt = prompt
  }
  if (metadata.licensed_text === true) out[LICENSED_TEXT_KEY] = true

  return out
}

function promptFromPendingInteraction(input: unknown): ReturnType<typeof sanitizePromptDetail> {
  if (!isRecord(input)) return null
  const prompt = sanitizePromptDetail({
    promptId: input.interaction_id,
    promptInputType: input.input,
    promptOptions: input.options,
    promptQuestions: input.questions,
    promptPlaceholder: input.placeholder,
    promptProposalId: input.proposal_id,
  })
  return prompt?.promptId ? prompt : null
}

export const LICENSED_TEXT_KEY = 'licensedText'

export const readLicensedText = (metadata: Record<string, unknown> | undefined): boolean =>
  metadata?.licensed_text === true
