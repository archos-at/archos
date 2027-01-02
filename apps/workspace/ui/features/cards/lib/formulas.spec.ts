/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { answerCardSchema } from '@/shared/cards/schemas'
import cases from './formula-cases.json'
import {
  SURFACE_RESISTANCE,
  changedInputs,
  compileFormula,
  inputSlots,
  judgeFormula,
  limitOf,
  sourceValues,
  startedMetres,
  type FormulaCardData,
  type FormulaValues,
  type FormulaWords,
  type JudgedFormula,
  type CompiledFormula,
} from './formulas'

interface FormulaCase {
  id: string
  work: string
  card?: unknown
  base?: string
  overrides?: FormulaValues
  expect: {
    quantities: Record<string, number | null>
    undecidable?: Record<string, 'missing' | 'undefined'>
    checks: Record<string, string>
  }
}

const fixture = cases as unknown as { tolerance: number; cases: FormulaCase[] }
const byId = new Map(fixture.cases.map((entry) => [entry.id, entry]))

const words: FormulaWords = {
  line: (key) => key,
  term: (key, params) => [key, params?.group].filter(Boolean).join(' '),
}

const cardOf = (entry: FormulaCase): FormulaCardData =>
  answerCardSchema.parse(entry.card ?? byId.get(entry.base ?? '')?.card) as FormulaCardData

const run = (card: FormulaCardData, overrides: FormulaValues = {}) => {
  const values = { ...sourceValues(card.formula), ...overrides }
  const compiled = compileFormula(card.formula, values, words)
  return { values, compiled, judged: judgeFormula(compiled, values, card.site_binding) }
}

const STEP_OF: Record<string, string> = {
  step_measure: 'stepMeasure',
  route_length: 'routeLength',
  daylight_ratio: 'daylightShare',
  u_value: 'uValue',
  total_resistance: 'totalResistance',
  light_angle: 'lightAngle',
}

const quantity = (compiled: CompiledFormula, judged: JudgedFormula, name: string) => {
  if (name === 'required_share') {
    const check = judged.checks.find((entry) => entry.spec.id === 'daylightMin')
    return { value: check?.limit?.value ?? null, undecidable: null }
  }
  const index = compiled.steps.findIndex((step) => step.label === STEP_OF[name])
  expect(index, `no step computes ${name}`).toBeGreaterThanOrEqual(0)
  return judged.results[index]
}

describe('the hand-computed cases', () => {
  it.each(fixture.cases.map((entry) => [entry.id, entry] as const))('%s', (_id, entry) => {
    const { compiled, judged } = run(cardOf(entry), entry.overrides)
    for (const [name, expected] of Object.entries(entry.expect.quantities)) {
      const actual = quantity(compiled, judged, name)
      if (expected == null) {
        expect(actual.value, `${entry.id}: ${name} must not be computed`).toBeNull()
      } else {
        expect(Math.abs((actual.value as number) - expected) / Math.abs(expected)).toBeLessThan(fixture.tolerance)
      }
    }
    for (const [name, why] of Object.entries(entry.expect.undecidable ?? {})) {
      expect(quantity(compiled, judged, name).undecidable).toBe(why)
    }
    expect(Object.fromEntries(judged.checks.map((check) => [check.spec.id, check.status]))).toEqual(entry.expect.checks)
  })
})

describe('a limit is the passage the answer cites', () => {
  const reference = { document: 'Regelwerk', section: '1', edition: 'Ausgabe 1', excerpt: '59 65 0,35 24' }
  const open = { at_least: null, at_most: null, reduced_by_percent: null, reference }

  it('reads the comparison off the ends that are given', () => {
    expect(limitOf({ ...open, at_least: 59, at_most: 65 })).toEqual({ comparator: 'between', value: 59, upper: 65 })
    expect(limitOf({ ...open, at_least: 59 })).toEqual({ comparator: '>=', value: 59 })
    expect(limitOf({ ...open, at_most: 65 })).toEqual({ comparator: '<=', value: 65 })
    expect(limitOf(open)).toBeNull()
  })

  it('takes off the share the passage asks to stay below a tabulated value', () => {
    expect(limitOf({ ...open, at_most: 0.35, reduced_by_percent: 24 })).toEqual({ comparator: '<=', value: 0.266 })
  })

  it('shows each check with the reference it was given', () => {
    const { judged } = run(cardOf(byId.get('stair-dwelling') as FormulaCase))
    const riser = judged.checks.find((check) => check.spec.id === 'riserMax')
    expect(riser?.spec.reference.excerpt).toBe('Wohnungstreppen: Stufenhöhe höchstens 20 cm, Stufenauftritt mindestens 24 cm')
    expect(riser?.limit?.value).toBe(20)
  })

  it.each(['stair-main-within', 'route-within-40-m', 'daylight-above-12-percent', 'u-value-external-wall'])(
    'computes %s without a verdict where no limit is given',
    (id) => {
      const card = structuredClone(cardOf(byId.get(id) as FormulaCase))
      const formula = card.formula as unknown as Record<string, unknown>
      for (const key of Object.keys(formula)) if (key === 'limit' || key.endsWith('_limit')) delete formula[key]
      const { judged } = run(card)
      expect(judged.checks).toEqual([])
      expect(judged.results.at(-1)?.value).toBeGreaterThan(0)
    }
  )

  it('counts started metres', () => {
    expect([3, 3.0000000000001, 3.1, 4, 4.1].map((value) => startedMetres(value, 3))).toEqual([0, 0, 1, 1, 2])
  })

  it('works out U with the surface resistances of EN ISO 6946, Table 7', () => {
    expect(SURFACE_RESISTANCE).toEqual({
      horizontal: { inside: 0.13, outside: 0.04 },
      upward: { inside: 0.1, outside: 0.04 },
      downward: { inside: 0.17, outside: 0.04 },
    })
  })
})

describe('a Rechenweg that reads the way it adds up', () => {
  const wall = cardOf(byId.get('u-value-external-wall') as FormulaCase)

  it('compiles to calculation steps: a line per layer, then R_T, then U, d in metres', () => {
    const { compiled } = run(wall)
    expect(compiled.steps.map((step) => [step.label, step.operation])).toEqual([
      ['layerResistance', 'quotient'],
      ['layerResistance', 'quotient'],
      ['layerResistance', 'quotient'],
      ['layerResistance', 'quotient'],
      ['totalResistance', 'sum'],
      ['uValue', 'quotient'],
    ])
    expect(compiled.steps[2].operands[0]).toMatchObject({ value: 0.2, unit: 'm' })
    expect(compiled.steps[4].operands.slice(1, 5).map((operand) => operand.step)).toEqual([1, 2, 3, 4])
  })

  it('prints the resistances and their sum at one fixed precision', () => {
    const { judged } = run(wall)
    expect(judged.display.slice(0, 5)).toEqual(Array(5).fill({ decimals: 4, fixed: true }))
    expect(judged.display[5].decimals).toBeGreaterThanOrEqual(3)
  })

  it('derives the required daylight share as a step of its own when the case raises it', () => {
    const { compiled } = run(cardOf(byId.get('daylight-deep-room-under-a-loggia') as FormulaCase))
    expect(compiled.steps[0].label).toBe('requiredShare')
    expect(compiled.steps[0].operands.map((operand) => operand.value)).toEqual([15, 2, 2])
  })
})

describe('inputs and their source values', () => {
  const stair = cardOf(byId.get('stair-main-within') as FormulaCase)

  it('lays the inputs out in reading order, with the formula’s units', () => {
    expect(inputSlots(stair.formula).map((slot) => [slot.key, slot.unit, slot.min, slot.max, slot.step])).toEqual([
      ['riser', 'cm', 10, 25, 0.5],
      ['going', 'cm', 20, 40, 0.5],
    ])
  })

  it('drops a bound the source value breaks, which the TS schema does not refuse', () => {
    const raw = {
      type: 'formula',
      title: 'Stiege',
      formula: {
        name: 'stair_step_rule',
        riser: { value: 30, min: 10, max: 25 },
        going: { value: 29, min: 40, max: 20 },
      },
    }
    const card = answerCardSchema.parse(raw) as FormulaCardData
    const [riser, going] = inputSlots(card.formula)
    expect([riser.min, riser.max]).toEqual([10, null])
    expect([going.min, going.max]).toEqual([0, null])
  })

  it('marks λ and the Bodenfläche as quantities that cannot be 0', () => {
    const wall = cardOf(byId.get('u-value-external-wall') as FormulaCase)
    expect(inputSlots(wall.formula).filter((slot) => slot.positive).map((slot) => slot.labelKey)).toEqual(Array(4).fill('conductivity'))
  })

  it('restores exactly the source values, and knows which inputs the reader changed', () => {
    const source = sourceValues(stair.formula)
    expect(source).toEqual({ riser: 17, going: 29 })
    expect([...changedInputs(source, { ...source, riser: 19 })]).toEqual(['riser'])
    expect(changedInputs(source, { ...source }).size).toBe(0)
    expect([...changedInputs(source, { ...source, going: null })]).toEqual(['going'])
  })
})
