import { z } from 'zod'
import { SOURCE_KINDS } from '@/shared/vocabularies.generated'

/** `verbatim`: the quoted words stand there; `absent`: they no longer do; `unread`: nothing to compare with; `no-document`: none the reader may open; `unquoted`: a place without its words. */
export const CITED_STANDINGS = ['verbatim', 'absent', 'unread', 'no-document', 'unquoted'] as const

const share = z.number().min(0).max(1)
const citedRegionSchema = z.object({ box: z.tuple([share, share, share, share]), label: z.string().optional() })

export const citedSourceSchema = z.object({
  /** `citationKey` of the citation this is the source of. */
  key: z.string(),
  title: z.string(),
  kind: z.enum(SOURCE_KINDS),
  documentId: z.string().nullable(),
  fileName: z.string().nullable(),
  collection: z.string().nullable(),
  shelf: z.string().nullable(),
  projectId: z.string().nullable(),
  /** Opens the document at the place, here in the workspace; null where the reader has none. */
  href: z.string().nullable(),
  publicUrl: z.string().nullable(),
  page: z.number().int().nullable(),
  clause: z.string().nullable(),
  quote: z.string().nullable(),
  standing: z.enum(CITED_STANDINGS),
  regions: z.array(citedRegionSchema).optional(),
})
export type CitedSource = z.infer<typeof citedSourceSchema>

export const citedSourcesSchema = z.object({ contentHash: z.string(), sources: z.array(citedSourceSchema) })
export type CitedSources = z.infer<typeof citedSourcesSchema>
