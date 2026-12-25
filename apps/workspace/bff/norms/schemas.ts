import { z } from 'zod'

export const NORM_RANKS = [
  'federal_law',
  'state_law',
  'ordinance',
  'authority_info',
  'external_standard',
] as const
export type NormRank = (typeof NORM_RANKS)[number]

export const normRankSchema = z.enum(NORM_RANKS)

export const LAW_RANKS = ['federal_law', 'state_law', 'ordinance'] as const
export type LawRank = (typeof LAW_RANKS)[number]

export function isLawRank(rank: NormRank): rank is LawRank {
  return (LAW_RANKS as readonly string[]).includes(rank)
}

export const normVerifySeedSchema = z.object({
  title_query: z.string().default(''),
  expect: z.string().optional(),
  exclude: z.array(z.string()).default([]),
  statute_number: z.string().optional(),
})
export type NormVerifySeed = z.infer<typeof normVerifySeedSchema>

export const normEntrySchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  short: z.string().min(1),
  rank: normRankSchema,
  federal_state: z.string().default(''),
  topics: z.array(z.string()).default([]),
  relevance: z.string().default(''),
  application: z.string().default(''),
  document_number: z.string().default(''),
  source_url: z.string().default(''),
  citation_url: z.string().default(''),
  full_law_url: z.string().default(''),
  aliases: z.array(z.string()).default([]),
  binding_note: z.string().nullish(),
  review_note: z.string().nullish(),
  verify: normVerifySeedSchema.nullish(),
  verified_at: z.string().default(''),
})
export type NormEntry = z.infer<typeof normEntrySchema>

export const normsFileSchema = z.object({
  version: z.literal(1),
  states: z.record(z.string(), z.string().nullable()).default({}),
  entries: z.array(normEntrySchema),
})
export type NormsFile = z.infer<typeof normsFileSchema>

export const normRegistryEnvelopeSchema = z.object({
  version: z.number(),
  registry: normsFileSchema,
})
export type NormRegistryEnvelope = z.infer<typeof normRegistryEnvelopeSchema>

export const putNormRegistryBodySchema = normRegistryEnvelopeSchema
export type PutNormRegistryBody = z.infer<typeof putNormRegistryBodySchema>

export const verifyNormRequestSchema = z.object({
  title_query: z.string().min(1),
  application: z.string().min(1),
  federal_state: z.string().optional(),
  expect: z.string().optional(),
  exclude: z.array(z.string()).optional(),
  statute_number: z.string().optional(),
})
export type VerifyNormRequest = z.infer<typeof verifyNormRequestSchema>

export const verifyCandidateSchema = z.object({
  title: z.string(),
  document_number: z.string(),
  citation_url: z.string(),
  full_law_url: z.string(),
})
export type VerifyCandidate = z.infer<typeof verifyCandidateSchema>

export const verifyNormResponseSchema = z.object({
  candidates: z.array(verifyCandidateSchema),
  verified_at: z.string(),
})
export type VerifyNormResponse = z.infer<typeof verifyNormResponseSchema>
