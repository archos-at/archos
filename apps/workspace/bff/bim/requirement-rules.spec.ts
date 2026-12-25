// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { requirementSchema, type RequirementInput } from '@/lib/base-knowledge/wire/requirement'
import { judgeRequirement } from '@/lib/requirements/judge'
import { requirementRule } from './requirement-rules'
import { REQUIREMENT_RULES } from './rules'
import { citationOfRule } from './rule-report'
import { INVENTED_STAIRS } from './rule-basis.fixtures'
import { element, ruleOf, runBimRules } from './rules.fixtures'

const STAIRS = 'oib4-stair-rise-run-ratio'
const stair = (riser: number, going: number, name = 'T1') =>
  element({ ifcType: 'IfcStairFlight', name, properties: { Pset_StairFlightCommon: { RiserHeight: riser, TreadLength: going } } })
const judged = (riser: number, going: number, name?: string) => ruleOf(runBimRules([stair(riser, going, name)]), STAIRS)
const judge = (edit: Partial<RequirementInput>, riser: number, going: number) =>
  judgeRequirement(requirementSchema.parse({ ...INVENTED_STAIRS, ...edit }), { stair_riser_cm: riser, stair_going_cm: going })

describe('a stair against the requirement the record states', () => {
  it('passes a stair that every kind allows, and prints the limits of the record', () => {
    const rule = judged(0.16, 0.3)
    expect(rule).toMatchObject({ passed: 1 })
    expect(citationOfRule(rule)).toBe('Stair guideline, Edition 7, Punkt 7.1')
    expect(rule.thresholdDe).toBe('2h + b 56–64 cm; Public stairs: h ≤ 16 cm, b ≥ 30 cm; Private stairs: h ≤ 19,5 cm, b ≥ 22 cm')
  })

  it('leaves a stair open that one kind allows and another does not, whatever the stair is called', () => {
    for (const name of ['T1', 'Private stairs', 'Public stairs']) {
      const rule = judged(0.19, 0.24, name)
      expect(rule).toMatchObject({ passed: 0, failed: 0, undecidable: 1 })
      expect(rule.unknowns[0].reading).toContain('reicht für „Private stairs“, nicht für „Public stairs“')
    }
  })

  it('fails a stair no kind allows, and one outside a limit that holds for all, naming the exceptions', () => {
    expect(judged(0.2, 0.22).failures[0].reading).toBe(
      '2h + b = 62,0 cm, h = 20,0 cm, b = 22,0 cm — gefordert Public stairs: h ≤ 16 cm, b ≥ 30 cm; Private stairs: h ≤ 19,5 cm, b ≥ 22 cm; Ausnahmen in Punkt 7.8',
    )
    expect(judged(0.16, 0.34).failures[0].reading).toContain('gefordert 2h + b 56–64 cm')
  })

  it('follows the record: the same stair under other limits gets another verdict', () => {
    const oneKind = (max: number): Partial<RequirementInput> => ({
      statements: [INVENTED_STAIRS.statements[0], { case: 'Any stairs', clause: '1', force: 'required', quote: `Any stairs: at most ${max} cm`, limits: [{ of: { stair_riser_cm: 1 }, max }] }],
    })
    expect(judge(oneKind(17), 18, 26).status).toBe('fail')
    expect(judge(oneKind(18), 18, 26).status).toBe('pass')
  })

  it('takes a riser at the limit through unit conversion noise, and shows how far over it lies', () => {
    expect(judge({}, 0.16 * 100 + 1e-10, 30).status).toBe('pass')
    expect(judge({}, 16.04, 30)).toMatchObject({ status: 'undecidable', reading: expect.stringContaining('h = 16,04 cm') })
  })

  it('names what the model lacks', () => {
    const rule = ruleOf(runBimRules([element({ ifcType: 'IfcStairFlight', name: 'T1' })]), STAIRS)
    expect(rule).toMatchObject({ undecidable: 1, missing: [{ path: 'IfcStairFlight.RiserHeight / TreadLength', elements: 1 }] })
  })

  it('without a record only measures', () => {
    const rule = requirementRule(REQUIREMENT_RULES[0], null)
    expect(rule.judge(stair(0.3, 0.1), { bases: {} })).toEqual({ status: 'undecidable', reading: 'h = 30,0 cm, b = 10,0 cm' })
  })
})

describe('a room height against the requirement the record states', () => {
  const room = (heights: Record<string, number>) => element({ ifcType: 'IfcSpace', name: 'Wohnen', quantities: { Qto_SpaceBaseQuantities: heights } })
  const rule = REQUIREMENT_RULES.find(({ subject }) => subject === 'habitable_room')!
  const under = (force: 'required' | 'sufficient', heights: Record<string, number>) => {
    const requirement = requirementSchema.parse({
      subject: 'habitable_room',
      clause: '1',
      statements: [{ clause: '1', force, quote: 'The clear height is 2,40 m or more.', limits: [{ of: { room_clear_height_m: 1 }, min: 2.4 }] }],
    })
    return requirementRule(rule, { designation: 'Rooms', edition: 'Edition 1', requirement }).judge(room(heights), { bases: {} })
  }

  it('fails below a value the text demands, and leaves open below one it only calls sufficient', () => {
    expect(under('required', { FinishCeilingHeight: 2.39 })).toMatchObject({ status: 'fail', reading: expect.stringContaining('2,39 m') })
    expect(under('sufficient', { FinishCeilingHeight: 2.39 })).toMatchObject({ status: 'undecidable', reading: expect.stringContaining('eigens nachzuweisen') })
    expect(under('required', { FinishCeilingHeight: 2.5 - 0.1 - 1e-12 }).status).toBe('pass')
  })

  it('settles a fail from the gross height, which the clear one cannot exceed, and never a pass', () => {
    expect(under('required', { Height: 2.3 }).status).toBe('fail')
    expect(under('required', { Height: 2.6 })).toMatchObject({ status: 'undecidable', missing: 'Qto_SpaceBaseQuantities.FinishCeilingHeight' })
  })
})
