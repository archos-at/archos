import type { AnswerCard } from '@/shared/cards/schemas'
import type { CalculationLimitData, CalculationStepData, DimStatus, NormReferenceData } from '@/shared/cards/schemas'
import { DEGREES, evaluate, resultDecimals, verdictFor, type Derivation, type DerivationStep, type StepDisplay, type StepResult } from './calculate'

export type FormulaCardData = Extract<AnswerCard, { type: 'formula' }>
export type FormulaSpec = FormulaCardData['formula']
export type FormulaName = FormulaSpec['name']
type Rule<N extends FormulaName> = Extract<FormulaSpec, { name: N }>
export type FormulaInputData = Rule<'stair_step_rule'>['riser']
export type Component = Rule<'u_value'>['component']
type CitedLimit = NonNullable<Rule<'u_value'>['limit']>
type DaylightLimit = NonNullable<Rule<'daylight_ratio'>['limit']>
type HeatFlow = 'horizontal' | 'upward' | 'downward'

export type FormulaValues = Record<string, number | null>

export type InputLabel =
  | 'riser'
  | 'going'
  | 'thickness'
  | 'conductivity'
  | 'length'
  | 'openingArea'
  | 'floorArea'
  | 'roomDepth'
  | 'overhangDepth'
  | 'obstructionHeight'
  | 'obstructionDistance'

export interface InputSlot {
  key: string
  input: FormulaInputData
  unit: string
  labelKey: InputLabel
  group: string | null
  min: number | null
  max: number | null
  step: number | null
  positive: boolean
  editable: boolean
}

const HEAT_FLOW: Record<Component, HeatFlow> = {
  external_wall: 'horizontal',
  roof_or_ceiling_to_outside_air: 'upward',
  floor_over_outside_air: 'downward',
}

/** ÖNORM EN ISO 6946, Table 7: part of how U is worked out, not a requirement. */
export const SURFACE_RESISTANCE: Record<HeatFlow, { inside: number; outside: number }> = {
  horizontal: { inside: 0.13, outside: 0.04 },
  upward: { inside: 0.1, outside: 0.04 },
  downward: { inside: 0.17, outside: 0.04 },
}

/** The standard a formula itself comes from; what its result is held to is cited beside each check. */
export const FORMULA_SOURCES: Partial<Record<FormulaName, NormReferenceData>> = {
  u_value: { document: 'ÖNORM EN ISO 6946', section: null, edition: 'EN ISO 6946:2017', excerpt: null },
}

export function limitOf({ at_least, at_most, reduced_by_percent }: CitedLimit): CalculationLimitData | null {
  const reduced = (value: number) => (reduced_by_percent == null ? value : Number((value * (1 - reduced_by_percent / 100)).toFixed(6)))
  if (at_least != null && at_most != null) return { comparator: 'between', value: reduced(at_least), upper: reduced(at_most) }
  if (at_most != null) return { comparator: '<=', value: reduced(at_most) }
  return at_least == null ? null : { comparator: '>=', value: reduced(at_least) }
}

const EPSILON = 1e-9

export const startedMetres = (value: number, from: number): number => {
  const beyond = value - from
  return beyond <= EPSILON * Math.max(1, from) ? 0 : Math.ceil(beyond - EPSILON)
}

const finite = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null

const boundsOf = (input: FormulaInputData): { min: number | null; max: number | null } => {
  const value = finite(input.value)
  let min = finite(input.min)
  let max = finite(input.max)
  if (min != null && max != null && min >= max) {
    min = null
    max = null
  }
  if (value != null && min != null && value < min) min = null
  if (value != null && max != null && value > max) max = null
  const lowest = Math.max(0, min ?? 0)
  return { min: value != null && value < lowest ? null : lowest, max }
}

const slot = (
  key: string,
  input: FormulaInputData,
  unit: string,
  labelKey: InputLabel,
  group: string | null = null,
  positive = false
): InputSlot => {
  const step = finite(input.step)
  return {
    key,
    input,
    unit,
    labelKey,
    group,
    ...boundsOf(input),
    step: step != null && step > 0 ? step : null,
    positive,
    editable: input.editable !== false,
  }
}

const CM = 'cm'
const M = 'm'
const M2 = 'm²'
const LAMBDA = 'W/(m·K)'
const RESISTANCE = 'm²K/W'
const U = 'W/(m²K)'
const PERCENT = '%'

export function inputSlots(formula: FormulaSpec): InputSlot[] {
  switch (formula.name) {
    case 'stair_step_rule':
      return [slot('riser', formula.riser, CM, 'riser'), slot('going', formula.going, CM, 'going')]
    case 'escape_route_length':
      return formula.segments.map((segment, index) =>
        slot(`segments.${index}.length`, segment.length, M, 'length', segment.label)
      )
    case 'daylight_ratio':
      return [
        slot('opening_area', formula.opening_area, M2, 'openingArea'),
        slot('floor_area', formula.floor_area, M2, 'floorArea', null, true),
        slot('room_depth', formula.room_depth, M, 'roomDepth'),
        slot('overhang_depth', formula.overhang_depth, M, 'overhangDepth'),
      ]
    case 'light_angle':
      return [
        slot('height', formula.height, M, 'obstructionHeight'),
        slot('distance', formula.distance, M, 'obstructionDistance', null, true),
      ]
    case 'u_value':
      return formula.layers.flatMap((layer, index) => [
        slot(`layers.${index}.thickness`, layer.thickness, CM, 'thickness', layer.label),
        slot(`layers.${index}.conductivity`, layer.conductivity, LAMBDA, 'conductivity', layer.label, true),
      ])
  }
}

export function sourceValues(formula: FormulaSpec): FormulaValues {
  return Object.fromEntries(inputSlots(formula).map((entry) => [entry.key, finite(entry.input.value)]))
}

export function changedInputs(source: FormulaValues, current: FormulaValues): Set<string> {
  return new Set(Object.keys(source).filter((key) => !Object.is(source[key], current[key] ?? null)))
}

export type LineKey =
  | 'layerResistance'
  | 'totalResistance'
  | 'uValue'
  | 'stepMeasure'
  | 'routeLength'
  | 'daylightShare'
  | 'requiredShare'
  | 'lightAngle'

export type TermKey =
  | InputLabel
  | 'surfaceInside'
  | 'surfaceOutside'
  | 'layerResistance'
  | 'totalResistance'
  | 'baseShare'
  | 'raisedShare'
  | 'overhangIncrement'
  | 'depthIncrement'

export interface FormulaWords {
  line(key: LineKey, group?: string | null): string
  term(key: TermKey, params?: { group?: string | null; metres?: number; from?: number }): string
}

export type CheckId = 'stepRule' | 'riserMax' | 'goingMin' | 'uMax' | 'routeMax' | 'daylightMin' | 'lightAngleMax'

export interface CheckSpec {
  id: CheckId
  quantity: { kind: 'step'; index: number } | { kind: 'input'; key: string }
  unit: string
  limit: CalculationLimitData
  boundStep?: number
  reference: NormReferenceData
  dependsOn: string[]
}

export interface CompiledFormula {
  steps: DerivationStep[]
  display: StepDisplay[]
  checks: CheckSpec[]
  tint: CheckId
  zeroInput?: InputLabel
}

function checksOf(cited: CitedLimit | null | undefined, check: Omit<CheckSpec, 'limit' | 'reference'>): CheckSpec[] {
  const limit = cited ? limitOf(cited) : null
  return cited && limit ? [{ ...check, limit, reference: cited.reference }] : []
}

const at = (values: FormulaValues, key: string): number | null => finite(values[key])

function compileStair(formula: Rule<'stair_step_rule'>, values: FormulaValues, words: FormulaWords): CompiledFormula {
  return {
    steps: [
      {
        label: words.line('stepMeasure'),
        operation: 'sum',
        unit: CM,
        operands: [
          { label: words.term('riser'), value: at(values, 'riser'), unit: CM, factor: 2 },
          { label: words.term('going'), value: at(values, 'going'), unit: CM },
        ],
      },
    ],
    display: [{ decimals: 2 }],
    checks: [
      ...checksOf(formula.step_measure_limit, { id: 'stepRule', quantity: { kind: 'step', index: 0 }, unit: CM, dependsOn: ['riser', 'going'] }),
      ...checksOf(formula.riser_limit, { id: 'riserMax', quantity: { kind: 'input', key: 'riser' }, unit: CM, dependsOn: ['riser'] }),
      ...checksOf(formula.going_limit, { id: 'goingMin', quantity: { kind: 'input', key: 'going' }, unit: CM, dependsOn: ['going'] }),
    ],
    tint: 'stepRule',
  }
}

function compileRoute(
  formula: Rule<'escape_route_length'>,
  values: FormulaValues,
  words: FormulaWords
): CompiledFormula {
  const keys = formula.segments.map((_, index) => `segments.${index}.length`)
  return {
    steps: [
      {
        label: words.line('routeLength'),
        operation: 'sum',
        unit: M,
        operands: formula.segments.map((segment, index) => ({
          label: words.term('length', { group: segment.label }),
          value: at(values, keys[index]),
          unit: M,
        })),
      },
    ],
    display: [{ decimals: 2 }],
    checks: checksOf(formula.limit, { id: 'routeMax', quantity: { kind: 'step', index: 0 }, unit: M, dependsOn: keys }),
    tint: 'routeMax',
  }
}

const incrementMetres = (value: number | null, increment: DaylightLimit['per_depth']): number | null =>
  increment == null ? 0 : value == null ? null : startedMetres(value, increment.beyond_m)

/** The share the passage asks for in this room, and the step that adds it up where something raises it. */
function requiredShare(limit: DaylightLimit, overhang: number | null, depth: number | null, words: FormulaWords) {
  const { raised, per_overhang: perOverhang, per_depth: perDepth } = limit
  const isRaised = raised != null && overhang != null && overhang > raised.beyond_overhang_m + EPSILON
  const base = raised != null && overhang == null ? null : isRaised ? raised.percent : limit.base_percent
  const operands: CalculationStepData['operands'] = [
    { label: isRaised ? words.term('raisedShare', { from: raised.beyond_overhang_m }) : words.term('baseShare'), value: base, unit: PERCENT },
  ]
  const add = (key: TermKey, increment: DaylightLimit['per_depth'], metres: number | null) => {
    if (increment == null || metres === 0) return
    operands.push({
      label: words.term(key, { from: increment.beyond_m, metres: metres ?? undefined }),
      value: metres == null ? null : metres * increment.percent_per_metre,
      unit: PERCENT,
    })
  }
  add('overhangIncrement', perOverhang, incrementMetres(overhang, perOverhang))
  add('depthIncrement', perDepth, incrementMetres(depth, perDepth))
  const step: CalculationStepData | null =
    base == null || operands.length > 1 ? { label: words.line('requiredShare'), operation: 'sum', unit: PERCENT, operands } : null
  return { base: base ?? limit.base_percent, step }
}

function compileDaylight(formula: Rule<'daylight_ratio'>, values: FormulaValues, words: FormulaWords): CompiledFormula {
  const { limit } = formula
  const required = limit ? requiredShare(limit, at(values, 'overhang_depth'), at(values, 'room_depth'), words) : null
  const share: CalculationStepData = {
    label: words.line('daylightShare'),
    operation: 'percent_ratio',
    unit: PERCENT,
    operands: [
      { label: words.term('openingArea'), value: at(values, 'opening_area'), unit: M2 },
      { label: words.term('floorArea'), value: at(values, 'floor_area'), unit: M2 },
    ],
  }
  const steps = required?.step ? [required.step, share] : [share]
  return {
    steps,
    display: steps.map(() => ({ decimals: 2 })),
    checks:
      limit && required
        ? [
            {
              id: 'daylightMin',
              quantity: { kind: 'step', index: steps.length - 1 },
              unit: PERCENT,
              limit: { comparator: '>=', value: required.base },
              boundStep: required.step ? 0 : undefined,
              reference: limit.reference,
              dependsOn: ['opening_area', 'floor_area', 'room_depth', 'overhang_depth'],
            },
          ]
        : [],
    tint: 'daylightMin',
    zeroInput: 'floorArea',
  }
}

function compileLightAngle(formula: Rule<'light_angle'>, values: FormulaValues, words: FormulaWords): CompiledFormula {
  return {
    steps: [
      {
        label: words.line('lightAngle'),
        operation: 'angle',
        unit: DEGREES,
        operands: [
          { label: words.term('obstructionHeight'), value: at(values, 'height'), unit: M },
          { label: words.term('obstructionDistance'), value: at(values, 'distance'), unit: M },
        ],
      },
    ],
    display: [{ decimals: 1 }],
    checks: checksOf(formula.limit, { id: 'lightAngleMax', quantity: { kind: 'step', index: 0 }, unit: DEGREES, dependsOn: ['height', 'distance'] }),
    tint: 'lightAngleMax',
    zeroInput: 'obstructionDistance',
  }
}

function compileUValue(formula: Rule<'u_value'>, values: FormulaValues, words: FormulaWords): CompiledFormula {
  const surface = SURFACE_RESISTANCE[HEAT_FLOW[formula.component]]
  const layerSteps: CalculationStepData[] = formula.layers.map((layer, index) => {
    const thickness = at(values, `layers.${index}.thickness`)
    return {
      label: words.line('layerResistance', layer.label),
      operation: 'quotient',
      unit: RESISTANCE,
      operands: [
        { label: words.term('thickness', { group: layer.label }), value: thickness == null ? null : thickness / 100, unit: M },
        { label: words.term('conductivity', { group: layer.label }), value: at(values, `layers.${index}.conductivity`), unit: LAMBDA },
      ],
    }
  })
  const total: CalculationStepData = {
    label: words.line('totalResistance'),
    operation: 'sum',
    unit: RESISTANCE,
    operands: [
      { label: words.term('surfaceInside'), value: surface.inside, unit: RESISTANCE },
      ...formula.layers.map((layer, index) => ({
        label: words.term('layerResistance', { group: layer.label }),
        step: index + 1,
      })),
      { label: words.term('surfaceOutside'), value: surface.outside, unit: RESISTANCE },
    ],
  }
  const transmittance: CalculationStepData = {
    label: words.line('uValue'),
    operation: 'quotient',
    unit: U,
    operands: [
      { label: '', value: 1 },
      { label: words.term('totalResistance'), step: formula.layers.length + 1 },
    ],
  }
  const keys = formula.layers.flatMap((_, index) => [`layers.${index}.thickness`, `layers.${index}.conductivity`])
  return {
    steps: [...layerSteps, total, transmittance],
    display: [...layerSteps.map(() => ({ decimals: 4, fixed: true })), { decimals: 4, fixed: true }, { decimals: 3 }],
    checks: checksOf(formula.limit, { id: 'uMax', quantity: { kind: 'step', index: formula.layers.length + 1 }, unit: U, dependsOn: keys }),
    tint: 'uMax',
    zeroInput: 'conductivity',
  }
}

export function compileFormula(formula: FormulaSpec, values: FormulaValues, words: FormulaWords): CompiledFormula {
  switch (formula.name) {
    case 'stair_step_rule':
      return compileStair(formula, values, words)
    case 'escape_route_length':
      return compileRoute(formula, values, words)
    case 'daylight_ratio':
      return compileDaylight(formula, values, words)
    case 'light_angle':
      return compileLightAngle(formula, values, words)
    case 'u_value':
      return compileUValue(formula, values, words)
  }
}

export type SiteBinding = NonNullable<FormulaCardData['site_binding']>

export type HoldReason = 'siteUnknown' | 'unsettled' | 'unavailable' | 'otherEdition'

const COVERAGE_HOLD = {
  unsettled: 'unsettled',
  site_unknown: 'siteUnknown',
  unavailable: 'unavailable',
} as const satisfies Record<Exclude<SiteBinding['coverage'], 'settled'>, HoldReason>

export interface EditionHold {
  reason: HoldReason
  edition: string
  binding: string | null
}

const AFTER_DESIGNATION = /^(?:$|[\s:,;(–-])/

const names = (written: string, designation: string): boolean =>
  written.startsWith(designation) && AFTER_DESIGNATION.test(written.slice(designation.length))

const sameEdition = (written: string, label: string): boolean =>
  written === label || (written !== '' && (label.endsWith(` ${written}`) || written.endsWith(` ${label}`)))

export function editionHold(reference: NormReferenceData, site: SiteBinding | null | undefined): EditionHold | null {
  const edition = reference.edition ?? ''
  const hold = (reason: HoldReason, binding: string | null = null): EditionHold => ({ reason, edition, binding })
  if (!site) return null
  if (site.coverage !== 'settled') return hold(COVERAGE_HOLD[site.coverage])
  const binds = site.editions?.find((entry) => names(reference.document, entry.designation))
  if (!binds) return hold('siteUnknown')
  if (binds.scope_unsettled) return hold('unsettled')
  if (!binds.edition_label) return hold('siteUnknown')
  return sameEdition(edition, binds.edition_label) ? null : hold('otherEdition', binds.edition_label)
}

export interface LimitCheck {
  spec: CheckSpec
  quantity: StepResult
  limit: CalculationLimitData | null
  status: DimStatus
  decimals: number
  hold: EditionHold | null
}

export interface JudgedFormula {
  results: Derivation
  checks: LimitCheck[]
  display: StepDisplay[]
}

const inputResult = (value: number | null, unit: string): StepResult => ({
  value,
  tolerance: null,
  unit,
  undecidable: value == null ? 'missing' : null,
})

export function judgeFormula(
  compiled: CompiledFormula,
  values: FormulaValues,
  site: SiteBinding | null | undefined
): JudgedFormula {
  const results = evaluate(compiled.steps)
  const checks = compiled.checks.map((spec): LimitCheck => {
    const hold = editionHold(spec.reference, site)
    const quantity =
      spec.quantity.kind === 'step' ? results[spec.quantity.index] : inputResult(at(values, spec.quantity.key), spec.unit)
    const derived = spec.boundStep == null ? undefined : results[spec.boundStep]
    const limit =
      derived === undefined ? spec.limit : derived.value == null ? null : { ...spec.limit, value: derived.value }
    if (limit == null) return { spec, quantity, limit, status: 'needs_input', decimals: 2, hold }
    const status = verdictFor(quantity, limit) ?? 'needs_input'
    return { spec, quantity, limit, status, decimals: resultDecimals(quantity, limit), hold }
  })
  const display = compiled.display.map((entry, index) => {
    const needed = checks
      .filter((check) => check.spec.quantity.kind === 'step' && check.spec.quantity.index === index)
      .map((check) => check.decimals)
    return needed.length > 0 ? { ...entry, decimals: Math.max(entry.decimals, ...needed) } : entry
  })
  return { results, checks, display }
}
