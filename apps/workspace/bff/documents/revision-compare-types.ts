import { z } from 'zod'

export const NO_VISIBLE_CHANGE = 'keine sichtbare Änderung'

export const revisionCompareBodySchema = z.object({
  older: z.guid(),
  page: z.number().int().min(1).max(2000).default(1),
})

export interface CompareFigureChange {
  kind: 'changed' | 'added' | 'removed'
  before: string | null
  after: string | null
}

/** What changed at a place, as data, when both revisions were read as drawings. */
export interface CompareChange {
  figures: CompareFigureChange[]
  more_figures: number
  lines: 'changed' | 'added' | 'removed' | null
  markup: string | null
}

export const TRIAGE_KINDS = ['dimension', 'layout', 'opening', 'label', 'equipment', 'sheet', 'graphics'] as const

/** What the decision model saw in the two crops of a place: which kind of change, and whether a checker needs to look. */
export interface CompareTriage {
  kind: (typeof TRIAGE_KINDS)[number]
  sure: number
  matters: number
}

export const MINOR_BELOW = 0.5

interface Triaged {
  triage?: { matters: number } | null
}

export const mattersOf = (item: Triaged): number => item.triage?.matters ?? 1

export const isMinor = (item: Triaged): boolean => mattersOf(item) < MINOR_BELOW

export const byImportance = <T extends Triaged>(items: readonly T[]): T[] =>
  items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => mattersOf(b.item) - mattersOf(a.item) || a.index - b.index)
    .map(({ item }) => item)

export interface CompareRegion {
  page: number
  x: number
  y: number
  w: number
  h: number
  label: string
  change?: CompareChange
  triage?: CompareTriage
}

export interface CompareFacts {
  places: number
  unmarked: number
  shifted: boolean
  anchors: number
  markups: number
}

const unit = z.number().min(0).max(1)

const compareRegionSchema = z.object({
  page: z.number().int().min(1),
  x: unit,
  y: unit,
  w: unit.refine((w) => w > 0),
  h: unit.refine((h) => h > 0),
  label: z.string().trim().min(1).max(200),
  change: z
    .object({
      figures: z
        .array(
          z.object({
            kind: z.enum(['changed', 'added', 'removed']),
            before: z.string().max(200).nullable(),
            after: z.string().max(200).nullable(),
          }),
        )
        .max(3),
      more_figures: z.number().int().min(0),
      lines: z.enum(['changed', 'added', 'removed']).nullable(),
      markup: z.string().max(40).nullable(),
    })
    .nullish()
    .transform((value) => value ?? undefined),
  triage: z
    .object({ kind: z.enum(TRIAGE_KINDS), sure: unit, matters: unit })
    .nullish()
    .catch(undefined)
    .transform((value) => value ?? undefined),
})

const factsSchema = z.object({
  places: z.number().int().min(0),
  unmarked: z.number().int().min(0),
  shifted: z.boolean(),
  anchors: z.number().int().min(0),
  markups: z.number().int().min(0),
})

export interface CompareOpening {
  page: number
  x: number
  y: number
  w: number
  h: number
  tag: string
  size: string | null
  side: 'older' | 'newer'
  counterpart: 'opening' | 'wall'
}

const MAX_OPENINGS = 200

const openingSchema = z.object({
  page: z.number().int().min(1),
  x: unit,
  y: unit,
  w: unit,
  h: unit,
  tag: z.string().trim().min(1).max(40),
  size: z.string().max(40).nullable(),
  side: z.enum(['older', 'newer']),
  counterpart: z.enum(['opening', 'wall']),
})

export interface CompareBox {
  x: number
  y: number
  w: number
  h: number
}

export interface CompareShift {
  x: number
  y: number
}

export interface CompareMove {
  page: number
  before: CompareBox
  after: CompareBox
  shift_mm: CompareShift
  shift_m: CompareShift | null
  scale: number | null
}

const MAX_MOVES = 24

const boxSchema = z.object({ x: unit, y: unit, w: unit, h: unit })
const shiftSchema = z.object({ x: z.number().finite(), y: z.number().finite() })

const moveSchema = z.object({
  page: z.number().int().min(1),
  before: boxSchema,
  after: boxSchema,
  shift_mm: shiftSchema,
  shift_m: shiftSchema.nullable(),
  scale: z.number().positive().nullable(),
})

const listOf = <T>(raw: unknown, schema: z.ZodType<T>, max: number): T[] =>
  (Array.isArray(raw) ? raw : [])
    .map((item) => schema.safeParse(item))
    .flatMap((parsed) => (parsed.success ? [parsed.data] : []))
    .slice(0, max)

export type CompareMethod = 'geometry' | 'vision'

/** [a, b, c, d, e, f]: a point (x, y) in shares of the older page lies at (a·x + c·y + e, b·x + d·y + f) on the newer. */
export type CompareAlignment = [number, number, number, number, number, number]

export interface RevisionVisualChanges {
  regions: CompareRegion[]
  summary: string[]
  method?: CompareMethod
  alignment?: CompareAlignment | null
  facts?: CompareFacts | null
  openings?: CompareOpening[]
  moves?: CompareMove[]
}

const matrixSchema = z.array(z.number().finite()).length(6)
const alreadyParsedSchema = matrixSchema
const alignmentSchema = z.union([alreadyParsedSchema, z.object({ matrix: matrixSchema }).transform(({ matrix }) => matrix)])

const MAX_REGIONS = 12
const MAX_SUMMARY_LINES = 8

export function parseRevisionVisualChanges(raw: unknown): RevisionVisualChanges {
  const body = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
  const regions = (Array.isArray(body.regions) ? body.regions : [])
    .map((item) => compareRegionSchema.safeParse(item))
    .flatMap((parsed) => (parsed.success ? [parsed.data] : []))
    .slice(0, MAX_REGIONS)
  const summary = (Array.isArray(body.summary) ? body.summary : [])
    .flatMap((line) => (typeof line === 'string' && line.trim() ? [line.trim()] : []))
    .slice(0, MAX_SUMMARY_LINES)
  const words = regions.length === 0 && summary.length === 0 ? [NO_VISIBLE_CHANGE] : summary
  if (body.method !== 'geometry') return { regions, summary: words }
  const placed = alignmentSchema.safeParse(body.alignment)
  const facts = factsSchema.safeParse(body.facts)
  return {
    regions,
    summary: words,
    method: 'geometry',
    alignment: placed.success ? (placed.data as CompareAlignment) : null,
    facts: facts.success ? facts.data : null,
    openings: listOf(body.openings, openingSchema, MAX_OPENINGS),
    moves: listOf(body.moves, moveSchema, MAX_MOVES),
  }
}
