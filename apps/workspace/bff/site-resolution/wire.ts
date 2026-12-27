import { isUnit, MAX_UNIT_LENGTH } from './unit'
import { z } from 'zod'

export const SITE_RESOLVE_MAX_CANDIDATES = 8

export const siteResolveQuerySchema = z.object({
  q: z.string().trim().min(3).max(200).describe('The address as typed.'),
})
export type SiteResolveQuery = z.infer<typeof siteResolveQuerySchema>

export const competentBodySchema = z.object({
  authorityId: z.string(),
  name: z.string().nullable(),
  role: z.enum(['decides', 'consents', 'checks']),
})

export const siteAuthoritySchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('decided'),
    bodies: z.array(competentBodySchema).min(1),
    rulesetId: z.string(),
    territoryId: z.string(),
    citation: z.string().nullable(),
  }),
  z.object({
    status: z.literal('undetermined'),
    reason: z.enum(['no_territory', 'no_rule', 'unknown_inputs', 'no_row_applies', 'ambiguous_rules', 'rules_unreadable']),
    unknownInputs: z.array(z.string()).optional(),
  }),
])
export type SiteAuthority = z.infer<typeof siteAuthoritySchema>

const territorySchema = z.object({ territoryId: z.string(), name: z.string() })

export const registerSiteSchema = z.object({
  addressId: z.string(),
  label: z.string(),
  country: z.string().length(2),
  state: territorySchema.extend({
    federalState: z.string().nullable(),
  }).nullable(),
  municipality: territorySchema.extend({ code: z.string() }),
  locality: z.string().nullable(),
  postcode: z.string(),
  chain: z.array(z.string()),
  register: z.object({
    id: z.string(),
    referenceDate: z.string(),
    attribution: z.string(),
  }),
  unit: z.string().max(MAX_UNIT_LENGTH + 1).optional().describe('The staircase, door or flat typed after the house number, kept in the label; the register holds buildings only.'),
  authority: siteAuthoritySchema,
})
export type RegisterSite = z.infer<typeof registerSiteSchema>

export const SITE_SEARCH_MAX_SUGGESTIONS = 8

export const siteSearchQuerySchema = z.object({
  q: z.string().trim().min(3).max(200).describe('The address as typed so far.'),
})

export const siteCandidateSchema = registerSiteSchema.omit({ chain: true, authority: true }).extend({
  authority: siteAuthoritySchema.optional(),
})
export type SiteCandidate = z.infer<typeof siteCandidateSchema>

export const streetSuggestionSchema = z.object({
  streetName: z.string(),
  postcode: z.string(),
  municipality: z.string(),
  locality: z.string().nullable(),
  state: z.string().nullable(),
  addressCount: z.number().int(),
  fill: z.string(),
  caret: z.number().int().min(0),
})
export type StreetSuggestion = z.infer<typeof streetSuggestionSchema>

export const placeSuggestionSchema = z.object({
  name: z.string(),
  postcode: z.string().nullable(),
  municipality: z.string(),
  state: z.string().nullable(),
  fill: z.string(),
})
export type PlaceSuggestion = z.infer<typeof placeSuggestionSchema>

export const siteSuggestionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('address'), site: siteCandidateSchema }),
  z.object({ kind: z.literal('street'), street: streetSuggestionSchema }),
  z.object({ kind: z.literal('place'), place: placeSuggestionSchema }),
])
export type SiteSuggestion = z.infer<typeof siteSuggestionSchema>

export const siteSearchResponseSchema = z.object({
  register: z.boolean(),
  attribution: z.string().nullable(),
  suggestions: z.array(siteSuggestionSchema).max(SITE_SEARCH_MAX_SUGGESTIONS),
})
export type SiteSearchResponse = z.infer<typeof siteSearchResponseSchema>

export const UNVERIFIED_REASONS = ['incomplete', 'no_register', 'no_register_hit', 'ambiguous', 'multi_leaf', 'conflict'] as const
export type UnverifiedReason = (typeof UNVERIFIED_REASONS)[number]

export const siteResolutionSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('verified'), typed: z.string(), site: registerSiteSchema }),
  z.object({
    status: z.literal('unverified'),
    typed: z.string(),
    reason: z.enum(UNVERIFIED_REASONS),
    statedCountry: z.string().nullable(),
    candidates: z.array(registerSiteSchema).max(SITE_RESOLVE_MAX_CANDIDATES),
  }),
])
export type SiteResolution = z.infer<typeof siteResolutionSchema>

export const projectSiteSetBodySchema = z
  .object({
    addressId: z
      .string()
      .regex(/^[a-z]{2}-[a-z0-9-]{2,30}:[A-Za-z0-9._-]{1,64}$/)
      .optional()
      .describe('From knowledge-get `view: site`.'),
    typed: z
      .string()
      .trim()
      .min(3)
      .max(200)
      .optional()
      .describe('The address as typed.'),
    unit: z
      .string()
      .refine(isUnit, 'A staircase, door or flat after the house number, such as /2, /2/5 or Stiege 2 Top 5.')
      .optional()
      .describe('With addressId: the staircase, door or flat to keep after the house number.'),
  })
  .strict()
export type ProjectSiteSetBody = z.infer<typeof projectSiteSetBodySchema>

export const projectSiteSetResponseSchema = z.object({
  resolution: siteResolutionSchema,
  profileVersion: z.number().int(),
})
export type ProjectSiteSetResponse = z.infer<typeof projectSiteSetResponseSchema>
