// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { requirementSchema, type RequirementInput } from '@/lib/base-knowledge/wire/requirement'
import { INVENTED_STAIRS } from '@/lib/bim/rule-basis.fixtures'
import { judgeRequirement, type Measured } from './judge'

const STAIRS = requirementSchema.parse(INVENTED_STAIRS)
const stair = (riser: number, going: number): Measured => ({ stair_riser_cm: riser, stair_going_cm: going })
const rooms = (statements: RequirementInput['statements']) => requirementSchema.parse({ subject: 'habitable_room', clause: '1', statements })
const height = (force: 'required' | 'sufficient', min: number) => ({
  clause: '1',
  force,
  quote: `The clear height is ${min} m or more.`,
  limits: [{ of: { room_clear_height_m: 1 }, min }],
})

describe('one judgement for every check', () => {
  it('decides once the case is named, and leaves it open while it is not', () => {
    expect(judgeRequirement(STAIRS, stair(19, 24)).status).toBe('undecidable')
    expect(judgeRequirement(STAIRS, stair(19, 24), 'Private stairs').status).toBe('pass')
    expect(judgeRequirement(STAIRS, stair(19, 24), 'Public stairs').status).toBe('fail')
  })

  it('never passes a case the requirement does not have', () => {
    expect(() => judgeRequirement(STAIRS, stair(50, 5), 'Privat stairs')).toThrow('no case "Privat stairs"')
  })

  it('judges nothing while a value is missing', () => {
    expect(judgeRequirement(STAIRS, { stair_riser_cm: 16 })).toEqual({ status: 'undecidable', reading: 'nicht angegeben: b' })
  })

  it('fails a missed demand even where a sufficient value is missed too', () => {
    const both = rooms([height('sufficient', 2.5), height('required', 2.1)])
    expect(judgeRequirement(both, { room_clear_height_m: 2 }).status).toBe('fail')
    expect(judgeRequirement(both, { room_clear_height_m: 2.3 }).status).toBe('undecidable')
  })
})
