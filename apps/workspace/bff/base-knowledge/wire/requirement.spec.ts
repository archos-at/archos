// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { INVENTED_STAIRS } from '@/lib/bim/rule-basis.fixtures'
import { requirementSchema, type RequirementInput } from './requirement'

const problems = (edit: (draft: RequirementInput) => void): string[] => {
  const draft = structuredClone(INVENTED_STAIRS)
  edit(draft)
  const parsed = requirementSchema.safeParse(draft)
  return parsed.success ? [] : parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`)
}

describe('a requirement states only what its quotes state', () => {
  it('accepts limits that stand in their own quotes, a decimal comma included (positive control)', () => {
    expect(problems(() => undefined)).toEqual([])
  })

  it('refuses two rows whose limits were swapped', () => {
    const found = problems(({ statements }) => {
      const [, first, second] = statements
      ;[first.limits, second.limits] = [second.limits, first.limits]
    })
    expect(found).toEqual([
      'statements.1.limits.0: the quote does not state 19.5',
      'statements.1.limits.1: the quote does not state 22',
      'statements.2.limits.0: the quote does not state 16',
      'statements.2.limits.1: the quote does not state 30',
    ])
  })

  it('refuses a case quoted with the whole table, where any number would pass', () => {
    const found = problems(({ statements }) => {
      statements[1].quote = '| Public stairs | 16 | 30 | | Private stairs | 19,5 | 22 |'
    })
    expect(found).toEqual(['statements.1.quote: the quote also names "Private stairs"; quote this one alone'])
  })

  it('lets a case name another one it excludes', () => {
    expect(
      problems(({ statements }) => {
        statements[1].case = 'Public stairs, except private stairs'
        statements[1].quote = '| Public stairs, except private stairs | 16 | 30 |'
      })
    ).toEqual([])
  })

  it('refuses a limit worked out instead of read, a quote without its case, and a case that stands twice', () => {
    expect(
      problems((draft) => {
        draft.statements[0].limits = [{ of: { stair_riser_cm: 2, stair_going_cm: 1 }, min: 56, max: 64 }]
      })
    ).toEqual(['statements.0.limits.0: the quote does not state 56', 'statements.0.limits.0: the quote does not state 64'])
    expect(problems(({ statements }) => void (statements[1].quote = '| 16 | 30 | of table 9'))).toEqual(['statements.1.quote: the quote does not name "Public stairs"'])
    expect(problems(({ statements }) => void statements.push(structuredClone(statements[1])))).toContain('statements.3.case: the case "Public stairs" stands twice')
  })

  it('refuses a limit that says nothing or says it twice, and a requirement without one', () => {
    expect(problems(({ statements }) => void (statements[1].limits[0] = { of: { stair_riser_cm: 1 } }))).toEqual(['statements.1.limits.0: states no limit'])
    expect(problems(({ statements }) => void (statements[0].limits[0].max = 60))).toEqual(['statements.0.limits.0: state either min and max or target and tolerance'])
    expect(problems((draft) => void (draft.statements = []))).toHaveLength(1)
  })

  it('takes no point number for a stated value', () => {
    expect(problems(({ statements }) => void (statements[0] = { ...statements[0], quote: 'Point 60.4.1 rules the step.' }))).toEqual([
      'statements.0.limits.0: the quote does not state 60',
      'statements.0.limits.0: the quote does not state 4',
    ])
  })
})
