import { describe, expect, it } from 'vitest'
import {
  PLAN_CHECK_LIFECYCLE,
  createPlanCheckRequestSchema,
  estimateEffort,
  findingGroupOf,
  planCheckAppPath,
  recordPointsRequestSchema,
  updatePlanCheckRequestSchema,
} from './wire'

const DOC = '0b7e8f2a-2222-4d1e-8f9a-3b4c5d6e7f80'
const POINT = '33333333-3333-4333-8333-333333333333'

describe('the plan check lifecycle', () => {
  it('starts only from planned and ends in done or cancelled', () => {
    expect(PLAN_CHECK_LIFECYCLE.sourcesOf('start')).toEqual(['planned'])
    expect(PLAN_CHECK_LIFECYCLE.sourcesOf('finish')).toEqual(['running'])
    expect(PLAN_CHECK_LIFECYCLE.sourcesOf('cancel')).toEqual(['planned', 'running'])
    expect(PLAN_CHECK_LIFECYCLE.finalStates).toEqual(['done', 'cancelled'])
    expect(PLAN_CHECK_LIFECYCLE.canTransition('done', 'running')).toBe(false)
  })
})

describe('the wire', () => {
  it('takes a plan with a file and defaults its role and points', () => {
    const parsed = createPlanCheckRequestSchema.parse({ title: ' Check ', documents: [{ documentId: DOC }] })
    expect(parsed).toMatchObject({ title: 'Check', points: [], documents: [{ documentId: DOC, role: 'subject' }] })
  })

  it('refuses a plan without a file, and a focus it does not know', () => {
    expect(createPlanCheckRequestSchema.safeParse({ title: 'x', documents: [] }).success).toBe(false)
    expect(
      createPlanCheckRequestSchema.safeParse({ title: 'x', documents: [{ documentId: DOC }], focus: ['statics'] }).success
    ).toBe(false)
  })

  it('wants a reason exactly for a point not checked or not decidable', () => {
    const one = (outcome: string, reason?: string) => recordPointsRequestSchema.safeParse({ points: [{ pointId: POINT, outcome, reason }] })
    expect(one('checked').success).toBe(true)
    expect(one('checked', 'because').success).toBe(false)
    expect(one('not_checked').success).toBe(false)
    expect(one('undecidable', 'The schedule states no areas').success).toBe(true)
    expect(one('planned').success).toBe(false)
  })

  it('refuses an empty change', () => {
    expect(updatePlanCheckRequestSchema.safeParse({}).success).toBe(false)
  })

  it('groups a finding by its kind until it carries its own state', () => {
    expect(findingGroupOf('defect')).toBe('deviation')
    expect(findingGroupOf('question')).toBe('undecidable')
    expect(findingGroupOf('hint')).toBe('note')
    expect(findingGroupOf('hint', 'met')).toBe('met')
    expect(findingGroupOf('defect', 'not_read')).toBe('not_read')
  })

  it('estimates an effort range that never promises less than it can keep', () => {
    const { low, high } = estimateEffort(10, 2, 3)
    expect(low).toBeGreaterThanOrEqual(2)
    expect(high).toBeGreaterThan(low)
    expect(estimateEffort(null, 2, 0).low).toBeGreaterThanOrEqual(2)
  })

  it('links the check into the app under the project', () => {
    expect(planCheckAppPath('p 1', 'c1')).toBe('/app/projects/p%201/checks/c1')
  })
})
