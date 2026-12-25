import type { Requirement, RequirementLimit, RequirementMeasure, RequirementStatement } from '@/lib/base-knowledge/wire/requirement'
import { decimal, measure, round } from '@/lib/bim/reading-format'

export type Measured = Partial<Record<RequirementMeasure, number | null>>
export interface Judgement {
  status: 'pass' | 'fail' | 'undecidable'
  reading: string
}

const MEASURE_DE: Record<RequirementMeasure, { symbol: string; unit: string; limitDigits: number; digits: number }> = {
  stair_riser_cm: { symbol: 'h', unit: 'cm', limitDigits: 0, digits: 1 },
  stair_going_cm: { symbol: 'b', unit: 'cm', limitDigits: 0, digits: 1 },
  room_clear_height_m: { symbol: 'lichte Raumhöhe', unit: 'm', limitDigits: 2, digits: 2 },
}

const measuresOf = (limit: RequirementLimit) => Object.keys(limit.of) as RequirementMeasure[]
const formatOf = (limit: RequirementLimit) => MEASURE_DE[measuresOf(limit)[0]]

function boundsOf(limit: RequirementLimit): { min?: number; max?: number } {
  if (limit.target === undefined || limit.tolerance === undefined) return { min: limit.min, max: limit.max }
  return { min: round(limit.target - limit.tolerance, 6), max: round(limit.target + limit.tolerance, 6) }
}

const expression = (limit: RequirementLimit): string =>
  measuresOf(limit)
    .map((key) => `${limit.of[key] === 1 ? '' : decimal(limit.of[key] ?? 1, 0)}${MEASURE_DE[key].symbol}`)
    .join(' + ')

function limitText(limit: RequirementLimit): string {
  const { min, max } = boundsOf(limit)
  const { unit, limitDigits } = formatOf(limit)
  const figure = (value: number) => decimal(value, limitDigits)
  if (min !== undefined && max !== undefined) return `${expression(limit)} ${figure(min)}–${figure(max)} ${unit}`
  return min !== undefined ? `${expression(limit)} ≥ ${figure(min)} ${unit}` : `${expression(limit)} ≤ ${figure(max ?? 0)} ${unit}`
}

const limitTexts = (limits: readonly RequirementLimit[]) => limits.map(limitText).join(', ')

export const statementText = (statement: RequirementStatement): string =>
  `${statement.case ? `${statement.case}: ` : ''}${limitTexts(statement.limits)}`

export const statementTexts = (statements: readonly RequirementStatement[]): string => statements.map(statementText).join('; ')

const valueOf = (limit: RequirementLimit, measured: Measured): number =>
  measuresOf(limit).reduce((sum, key) => sum + (limit.of[key] ?? 0) * (measured[key] ?? Number.NaN), 0)

/** Unit conversion noise only for a single measure; a sum of several holds to the millimetre. */
function meets(limit: RequirementLimit, value: number): boolean {
  const { min, max } = boundsOf(limit)
  const compared = round(value, measuresOf(limit).length > 1 ? 1 : 6)
  return (min === undefined || compared >= min) && (max === undefined || compared <= max)
}

const allMet = (statement: RequirementStatement, measured: Measured) => statement.limits.every((limit) => meets(limit, valueOf(limit, measured)))

export function measuredText(measured: Measured): string {
  if (Object.keys(measured).length === 0) return 'kein Wert angegeben'
  return (Object.entries(measured) as [RequirementMeasure, number][])
    .map(([key, value]) => `${MEASURE_DE[key].symbol} = ${decimal(round(value, 3), MEASURE_DE[key].digits)} ${MEASURE_DE[key].unit}`)
    .join(', ')
}

function readingOf(statements: readonly RequirementStatement[], measured: Measured): string {
  const byExpression = Map.groupBy(statements.flatMap((statement) => statement.limits), expression)
  return [...byExpression]
    .map(([text, limits]) => {
      const value = valueOf(limits[0], measured)
      const { unit, digits } = formatOf(limits[0])
      const agrees = (candidate: number) => limits.map((limit) => meets(limit, candidate)).join()
      const truth = agrees(value)
      return `${text} = ${measure(value, (candidate) => agrees(candidate) === truth, digits)} ${unit}`
    })
    .join(', ')
}

const quoted = (statements: readonly RequirementStatement[]) => statements.flatMap(({ case: name }) => (name ? [`„${name}“`] : [])).join(', ')

/** One judgement for every check, wherever the figures come from: a model, a drawing or a text. */
export function judgeRequirement(requirement: Requirement, measured: Measured, only?: string): Judgement {
  if (only !== undefined && !requirement.statements.some((statement) => statement.case === only)) {
    throw new Error(`The requirement has no case "${only}"`)
  }
  const statements = requirement.statements.filter((statement) => only === undefined || !statement.case || statement.case === only)
  const lacking = [...new Set(statements.flatMap(({ limits }) => limits.flatMap(measuresOf)))].filter((key) => typeof measured[key] !== 'number')
  if (lacking.length > 0) return { status: 'undecidable', reading: `nicht angegeben: ${lacking.map((key) => MEASURE_DE[key].symbol).join(', ')}` }
  const read = readingOf(statements, measured)
  const exceptions = [...new Set(requirement.exceptions.map((exception) => exception.clause))].join(', ')
  const departures = exceptions ? `; Ausnahmen in Punkt ${exceptions}` : ''
  const unmet = statements.filter((statement) => !allMet(statement, measured))
  if (unmet.length === 0) return { status: 'pass', reading: read }

  const missed = (missing: readonly RequirementStatement[]): Judgement =>
    missing.every((statement) => statement.force === 'required')
      ? { status: 'fail', reading: `${read} — gefordert ${statementTexts(missing)}${departures}` }
      : {
          status: 'undecidable',
          reading: `${read} — der Text sieht die Anforderung jedenfalls ab diesem Wert als erfüllt: ${statementTexts(missing)}; darunter ist sie eigens nachzuweisen${departures}`,
        }
  const always = unmet.filter((statement) => !statement.case)
  const demanded = always.filter((statement) => statement.force === 'required')
  if (demanded.length > 0) return missed(demanded)
  if (always.length > 0) return missed(always)
  const met = statements.filter((statement) => statement.case && !unmet.includes(statement))
  if (met.length === 0) return missed(unmet)
  return { status: 'undecidable', reading: `${read} — reicht für ${quoted(met)}, nicht für ${quoted(unmet)}; welcher Fall vorliegt, ist nicht angegeben` }
}
