import { z } from 'zod'
import type { CitationLineKey } from '@/shared/citation-line'
import type { PageRegion } from '@/shared/page-region'
import type { CitationProject, CitationSource, WireCitationSource } from '../../types'
import { citationFromWire } from '../wire-citation'

export const CITATIONS_PAYLOAD_VERSION = 1

const renameLegacyProjectNote = (value: unknown): unknown => {
  if (typeof value !== 'object' || value === null || !('landNote' in value)) return value
  const { landNote, ...rest } = value as Record<string, unknown>
  return 'federalStateNote' in rest ? rest : { ...rest, federalStateNote: landNote }
}

const wireSourceSchema = z
  .object({
    content: z.string().optional(),
    url: z.string().nullish(),
    title: z.string().nullish(),
    citation_key: z.string().nullish(),
    document_id: z.string().nullish(),
    stored_document_id: z.string().nullish(),
    collection: z.string().nullish(),
    source_type: z.string().nullish(),
    tool: z.string().nullish(),
    origin: z.string().nullish(),
    number: z.number().int().positive().nullish().catch(undefined),
    file_name: z.string().nullish(),
    page: z.number().int().positive().nullish().catch(undefined),
    clause: z.string().nullish(),
    punkt: z.string().nullish(),
    score: z.number().nullish(),
    snippet: z.string().nullish(),
    kind: z.string().nullish(),
    shelf: z.string().nullish(),
    lane: z.string().nullish(),
    lane_label: z.string().nullish(),
    binding_note: z.string().nullish(),
    binding_status: z.string().nullish(),
    regions: z.array(z.unknown()).nullish(),
    project: z
      .preprocess(
        renameLegacyProjectNote,
        z.object({
          id: z.string(),
          name: z.string(),
          status: z.string(),
          federalStateNote: z.string().nullish(),
        })
      )
      .nullish(),
    is_cited: z.boolean().nullish(),
  })
  .passthrough()

const payloadSchema = z.object({
  v: z.literal(CITATIONS_PAYLOAD_VERSION),
  sources: z.array(wireSourceSchema),
})

type StoredField = Exclude<keyof CitationSource, 'id' | 'timestamp' | 'line'>
type StoredKey = Exclude<keyof WireCitationSource, CitationLineKey> | 'is_cited'

const LABEL = 500
const IDENTIFIER = 256

/** Every field of a citation, the key it is stored under and the most characters of it a row keeps. */
export const STORED_CITATION_FIELDS = {
  content: ['content', 400],
  snippet: ['snippet', 1200],
  url: ['url', 2000],
  title: ['title', LABEL],
  fileName: ['file_name', LABEL],
  laneLabel: ['lane_label', LABEL],
  bindingNote: ['binding_note', LABEL],
  citationKey: ['citation_key', IDENTIFIER],
  documentId: ['document_id', IDENTIFIER],
  storedDocumentId: ['stored_document_id', IDENTIFIER],
  collection: ['collection', IDENTIFIER],
  sourceType: ['source_type', IDENTIFIER],
  tool: ['tool', IDENTIFIER],
  origin: ['origin', IDENTIFIER],
  clause: ['clause', IDENTIFIER],
  kind: ['kind', IDENTIFIER],
  shelf: ['shelf', IDENTIFIER],
  lane: ['lane', IDENTIFIER],
  bindingStatus: ['binding_status', IDENTIFIER],
  regions: ['regions', LABEL],
  project: ['project', LABEL],
  number: ['number', 0],
  page: ['page', 0],
  score: ['score', 0],
  isCited: ['is_cited', 0],
} as const satisfies Record<StoredField, readonly [StoredKey, number]>

export type StoredCitationSource = Partial<Omit<WireCitationSource, 'regions' | 'project'>> & {
  is_cited?: boolean
  regions?: PageRegion[]
  project?: CitationProject
}

export interface PersistedCitations {
  v: typeof CITATIONS_PAYLOAD_VERSION
  sources: StoredCitationSource[]
}

const bounded = (value: unknown, max: number): unknown => {
  if (typeof value === 'string') return value.slice(0, max)
  if (Array.isArray(value)) return value.map((entry) => bounded(entry, max))
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, bounded(entry, max)]))
  }
  return value
}

const storedSource = (citation: CitationSource): StoredCitationSource => {
  const stored: Record<string, unknown> = { ...citation.line }
  for (const [field, [key, max]] of Object.entries(STORED_CITATION_FIELDS)) {
    const value = citation[field as StoredField]
    const cutWouldBreakIt = field === 'url' && String(value).length > max
    if (value !== undefined && !cutWouldBreakIt) stored[key] = bounded(value, max)
  }
  return stored
}

export const encodeCitations = (
  citations: CitationSource[] | undefined
): PersistedCitations | undefined =>
  citations?.length ? { v: CITATIONS_PAYLOAD_VERSION, sources: citations.map(storedSource) } : undefined

export const decodeCitations = (value: unknown, timestamp: Date): CitationSource[] | undefined => {
  const sources = readSources(value)
  if (!sources?.length) return undefined

  const citations = sources.map((wire, index) =>
    citationFromWire(wire as WireCitationSource, {
      isCited: typeof wire.is_cited === 'boolean' ? wire.is_cited : undefined,
      id: `stored-${index}`,
      timestamp,
    })
  )
  return citations.length > 0 ? citations : undefined
}

const readSources = (value: unknown): Array<z.infer<typeof wireSourceSchema>> | null => {
  const versioned = payloadSchema.safeParse(value)
  if (versioned.success) return versioned.data.sources

  const legacy = z.array(z.record(z.string(), z.unknown())).safeParse(value)
  if (!legacy.success) return null
  const mapped = legacy.data.map((row) => ({
    ...row,
    citation_key: pickString(row.citation_key ?? row.citationKey),
    document_id: pickString(row.document_id ?? row.documentId),
    stored_document_id: pickString(row.stored_document_id ?? row.storedDocumentId),
    file_name: pickString(row.file_name ?? row.fileName),
    lane_label: pickString(row.lane_label ?? row.laneLabel),
    binding_note: pickString(row.binding_note ?? row.bindingNote),
    binding_status: pickString(row.binding_status ?? row.bindingStatus),
    source_type: pickString(row.source_type ?? row.sourceType),
    is_cited: typeof row.isCited === 'boolean' ? row.isCited : undefined,
    content: pickString(row.content) ?? '',
  }))
  const validated = z.array(wireSourceSchema).safeParse(mapped)
  return validated.success ? validated.data : null
}

const pickString = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value : undefined
