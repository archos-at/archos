import { z } from 'zod'
import { useApplicabilitySchema } from '../wire/project-law'
import { CONNECTING_FACTORS, COVERAGE_LEVELS, EDITION_ROLES, GATE_STATES, MAX_SCOPE_TERMS, PENDING_RULES, SITE_UNKNOWN_REASONS, TEXT_STATUSES } from '../wire/vocab'
import { MAX_SOURCE_REFS, sourceRefSchema } from '../chain/source-refs'

export const MAX_CONTEXT_USES = 500

export const MAX_SITE_PLACES = 16

export const MAX_ISSUER_CHARS = 200

export { GATE_STATES, type GateState } from '../wire/vocab'

export { SITE_UNKNOWN_REASONS } from '../wire/vocab'

export const SITE_CERTAINTY = ['verified', 'unverified'] as const

export const SITE_BASES = ['project', 'office', 'stated', 'question'] as const

export const USE_LABELS = ['uncurated_source', 'check_overdue', 'unchecked_since', 'depends_on_connecting_factor'] as const

export const FRESHNESS = ['current', 'check_due', 'newer_known', 'superseded'] as const

export const leafSchema = z
  .object({
    territoryId: z.string(),
    country: z.string().regex(/^[A-Z]{2}$/),
    certainty: z.enum(SITE_CERTAINTY),
    basis: z.enum(SITE_BASES),
    places: z.array(z.string()).max(MAX_SITE_PLACES),
    entitled: z.boolean(),
    coverage: z.enum(COVERAGE_LEVELS).nullable(),
    municipalLaw: z.boolean().nullable(),
  })
  .strict()

export const gateSchema = z
  .object({
    state: z.enum(GATE_STATES),
    reason: z.enum(SITE_UNKNOWN_REASONS).nullable(),
    leaves: z.array(leafSchema).max(8),
  })
  .strict()


export const MAX_CONTEXT_TEXT_CHARS = 16_000

export const useRouteSchema = z
  .object({
    workId: z.string(),
    designation: z.string().nullable(),
    editionLabel: z.string().nullable(),
    provision: z.string().max(300).nullable(),
  })
  .strict()

export const contextUseSchema = z
  .object({
    workId: z.string(),
    editionId: z.string().nullable(),
    role: z.enum(EDITION_ROLES),
    qualifier: z.enum(['uncurated', 'office_maintained']).nullable(),
    via: z.enum(['territory', 'relation', 'none']),
    route: useRouteSchema.nullable(),
    roleSince: z.iso.date().nullable(),
    date: z.iso.date(),
    freshness: z.enum(FRESHNESS),
    lastCheckedAt: z.iso.date().nullable(),
    connectsBy: z.array(z.enum(CONNECTING_FACTORS)).min(1),
    labels: z.array(z.enum(USE_LABELS)).max(USE_LABELS.length),
    corpusFiles: z.array(z.string()),
    title: z.string(),
    designation: z.string().nullable(),
    editionLabel: z.string().nullable(),
    issuer: z.string().max(MAX_ISSUER_CHARS).nullable(),
    sourceRefs: z.array(sourceRefSchema).max(MAX_SOURCE_REFS),
    sourceUrl: z.string().max(2000).nullable(),
    language: z.string().max(35).nullable(),
    textStatus: z.enum(TEXT_STATUSES).nullable(),
    applicability: useApplicabilitySchema.nullable(),
    relatedEditionId: z.string().nullable(),
    scopeTerms: z.array(z.string()).max(MAX_SCOPE_TERMS),
  })
  .strict()

export const procedureContextSchema = z
  .object({
    id: z.string(),
    procedureType: z.string().nullable(),
    filedOn: z.string().nullable(),
    decidedOn: z.string().nullable(),
    referenceDates: z.record(
      z.string(),
      z.object({ date: z.iso.date().nullable(), basis: z.enum(['undetermined', 'filed_on']) }).strict(),
    ),
  })
  .strict()

export const MAX_CONTEXT_SOURCES = 8
export const MAX_SOURCE_CONFIG_CHARS = 64_000

export const contextSourceSchema = z
  .object({
    key: z.string().min(1).max(80),
    revisionId: z.string().min(1).max(80),
    country: z.string().regex(/^[A-Z]{2}$/),
    config: z.record(z.string(), z.unknown()),
  })
  .strict()

export const MAX_CONTEXT_EDITIONS = 200
export const MAX_BINDING_TERRITORIES = 32
export const MAX_DEVIATIONS = 8
export const MAX_BINDING_PERIODS = 64

export const editionBindingSchema = z
  .object({
    territory: z.string(),
    workId: z.string(),
    designation: z.string().nullable(),
    title: z.string(),
    address: z.string().nullable(),
    since: z.iso.date().nullable(),
    sourceUrl: z.string().max(2000).nullable(),
    until: z.iso.date().optional(),
    deviations: z.array(z.string().max(400)).max(MAX_DEVIATIONS).optional(),
    transition: z
      .object({ pending: z.enum(PENDING_RULES), pendingOn: z.iso.date(), provision: z.string().max(400) })
      .strict()
      .optional()
      .describe('What the relation that started this edition here says of a procedure pending on pendingOn.'),
  })
  .strict()

export const contextEditionSchema = z
  .object({
    editionId: z.string(),
    designation: z.string().nullable(),
    title: z.string(),
    label: z.string(),
    bindings: z.array(editionBindingSchema).max(MAX_BINDING_TERRITORIES),
    corpusFiles: z.array(z.string()).max(16),
    interprets: z.string().optional(),
    periods: z.array(editionBindingSchema).max(MAX_BINDING_PERIODS).optional(),
  })
  .strict()

export const knowledgeContextSchema = z
  .object({
    gate: gateSchema,
    packs: z.array(z.object({ packId: z.string(), seq: z.number().int().nonnegative() }).strict()).max(16),
    chains: z.record(z.string(), z.array(z.string()).max(16)),
    date: z.iso.date(),
    procedures: z.array(procedureContextSchema).max(4),
    uses: z.array(contextUseSchema).max(MAX_CONTEXT_USES),
    text: z.string().max(MAX_CONTEXT_TEXT_CHARS).nullable(),
    retrieval: z.object({ countries: z.array(z.string().regex(/^[A-Z]{2}$/)).max(300) }).strict(),
    updatedSinceLastAnswer: z.array(z.string()).max(16).optional(),
    undetermined: z
      .array(
        z
          .object({ workId: z.string(), reason: z.enum(['history_not_held', 'edition_dates_unknown', 'ambiguous_editions']) })
          .strict(),
      )
      .max(MAX_CONTEXT_USES)
      .optional(),
    sources: z.array(contextSourceSchema).max(MAX_CONTEXT_SOURCES).optional(),
    sourcesDropped: z.array(z.string().max(80)).max(MAX_CONTEXT_SOURCES).optional(),
    editions: z.array(contextEditionSchema).max(MAX_CONTEXT_EDITIONS).optional(),
    placesMentioned: z.array(z.string()).max(MAX_SITE_PLACES).optional(),
  })
  .strict()

export type Leaf = z.infer<typeof leafSchema>
export type Gate = z.infer<typeof gateSchema>
export type UseRoute = z.infer<typeof useRouteSchema>
export type ContextUse = z.infer<typeof contextUseSchema>
export type ProcedureContext = z.infer<typeof procedureContextSchema>
export type KnowledgeContext = z.infer<typeof knowledgeContextSchema>
export type ContextSource = z.infer<typeof contextSourceSchema>
export type ContextEdition = z.infer<typeof contextEditionSchema>
export type ContextEditionBinding = z.infer<typeof editionBindingSchema>
export type UseLabel = (typeof USE_LABELS)[number]
