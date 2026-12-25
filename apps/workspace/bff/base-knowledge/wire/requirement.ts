import { z } from 'zod'
import { normalizeForQuote } from '@/lib/base-knowledge/platform/quote'

export const REQUIREMENT_MEASURES = {
  stair_flight: ['stair_riser_cm', 'stair_going_cm'],
  habitable_room: ['room_clear_height_m'],
} as const
export type RequirementSubject = keyof typeof REQUIREMENT_MEASURES
export type RequirementMeasure = (typeof REQUIREMENT_MEASURES)[RequirementSubject][number]

export const REQUIREMENT_SUBJECTS = Object.keys(REQUIREMENT_MEASURES) as [RequirementSubject, ...RequirementSubject[]]
export const ALL_REQUIREMENT_MEASURES = [...new Set(Object.values(REQUIREMENT_MEASURES).flat())] as [RequirementMeasure, ...RequirementMeasure[]]

const clause = z.string().trim().min(1).max(80).refine((text) => !/[[\]]/.test(text), 'the point alone, without a source mark')
const quote = z.string().trim().min(1).max(1500).describe('As a cited capture has it; of a table, one row.')
const figure = z.number().positive()

const of = z
  .partialRecord(z.enum(ALL_REQUIREMENT_MEASURES), z.number().positive())
  .refine((terms) => Object.keys(terms).length > 0, 'names no measure')
  .describe('Factor per measure: 2 × riser + going is {stair_riser_cm: 2, stair_going_cm: 1}.')

const limitSchema = z
  .object({ of, min: figure.optional(), max: figure.optional(), target: figure.optional(), tolerance: figure.optional() })
  .strict()
export type RequirementLimit = z.infer<typeof limitSchema>

function limitProblem(limit: { min?: number; max?: number; target?: number; tolerance?: number }): string | null {
  const { min, max, target, tolerance } = limit
  if ((target === undefined) !== (tolerance === undefined)) return 'target and tolerance stand together'
  if (target !== undefined) return min === undefined && max === undefined ? null : 'state either min and max or target and tolerance'
  if (min === undefined && max === undefined) return 'states no limit'
  return min !== undefined && max !== undefined && min > max ? 'min lies above max' : null
}

const statementSchema = z
  .object({
    case: z.string().trim().min(3).max(200).optional().describe('The kind, as the text names it; omitted: all.'),
    clause,
    quote,
    force: z
      .enum(['required', 'sufficient'])
      .describe('sufficient: counts as met here; a miss is no breach.'),
    limits: z.array(limitSchema).min(1).max(10),
  })
  .strict()
export type RequirementStatement = z.infer<typeof statementSchema>

const numbersIn = (text: string): Set<number> =>
  new Set([...text.matchAll(/(?<![\d.,])\d+(?:[.,]\d+)?(?![.,]?\d)/g)].map(([number]) => Number(number.replace(',', '.'))))

const statedFigures = ({ min, max, target, tolerance }: RequirementLimit): number[] =>
  [min, max, target, tolerance].filter((value): value is number => value !== undefined)

const names = (text: string, name: string): boolean => normalizeForQuote(text).includes(normalizeForQuote(name))

export const requirementSchema = z
  .object({
    subject: z.enum(REQUIREMENT_SUBJECTS),
    clause: clause,
    statements: z.array(statementSchema).min(1).max(30),
    exceptions: z
      .array(z.object({ clause, quote }).strict())
      .max(20)
      .default([])
      .describe('Points allowing a departure.'),
  })
  .strict()
  .superRefine((requirement, context) => {
    const issue = (path: (string | number)[], message: string) => context.addIssue({ code: 'custom', path, message })
    const known: readonly string[] = REQUIREMENT_MEASURES[requirement.subject]
    requirement.statements.forEach((statement, index) => {
      const path = ['statements', index]
      const stated = numbersIn(statement.quote)
      statement.limits.forEach((limit, position) => {
        const at = [...path, 'limits', position]
        const problem = limitProblem(limit)
        if (problem) issue(at, problem)
        for (const measure of Object.keys(limit.of)) {
          if (!known.includes(measure)) issue([...at, 'of', measure], `${measure} is no measure of ${requirement.subject}`)
        }
        for (const value of statedFigures(limit)) if (!stated.has(value)) issue(at, `the quote does not state ${value}`)
      })
      const name = statement.case
      if (name && !names(statement.quote, name)) issue([...path, 'quote'], `the quote does not name "${name}"`)
      requirement.statements.forEach(({ case: other }, position) => {
        if (position === index || !other || (name && names(name, other))) return
        if (names(statement.quote, other)) issue([...path, 'quote'], `the quote also names "${other}"; quote this one alone`)
      })
      const twin = requirement.statements.findIndex(({ case: other }) => name && other && normalizeForQuote(other) === normalizeForQuote(name))
      if (twin >= 0 && twin < index) issue([...path, 'case'], `the case "${name}" stands twice`)
    })
  })
export type Requirement = z.infer<typeof requirementSchema>
export type RequirementInput = z.input<typeof requirementSchema>

export function requirementQuotes(requirement: Requirement): { quote: string; path: string }[] {
  return (['statements', 'exceptions'] as const).flatMap((part) =>
    requirement[part].map((entry, index) => ({ quote: entry.quote, path: `/${part}/${index}/quote` })),
  )
}
