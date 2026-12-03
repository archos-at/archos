/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { UnprocessableError } from '@/lib/api/errors'
import { findingChanges, findingLinkGroupId, findingOf } from './mark-values'
import { findingProblem, showsUnderFindingFilter } from './finding'
import {
  annotationProposalSchema,
  createAnnotationRequestSchema,
  internalAnnotationRequestSchema,
  updateAnnotationRequestSchema,
} from './types'

const GROUP = '7d1b2c3e-0000-4000-8000-000000000001'
const region = { page: 1, shape: 'region' as const, x: 0.1, y: 0.1, w: 0.2, h: 0.2, kind: 'defect' as const, body: 'Balcony' }
const point = { ...region, shape: 'point' as const, w: null, h: null }

describe('what a finding may be (the rules 0286 holds in the database)', () => {
  it('sits on a point or a region, never on a measurement', () => {
    expect(findingProblem({ shape: 'point', finding: 'deviation' })).toBeNull()
    expect(findingProblem({ shape: 'region', finding: 'met' })).toBeNull()
    expect(findingProblem({ shape: 'line', finding: 'deviation' })).toMatch(/not on a measurement/)
  })

  it('marks an area not read as a region only', () => {
    expect(findingProblem({ shape: 'region', finding: 'not_read' })).toBeNull()
    expect(findingProblem({ shape: 'point', finding: 'not_read' })).toMatch(/region/)
  })

  it('takes a group only with a finding', () => {
    expect(findingProblem({ shape: 'point', findingGroupId: GROUP })).toMatch(/goes with a finding/)
    expect(findingProblem({ shape: 'point' })).toBeNull()
  })

  it('refuses at the wire what the database would refuse', () => {
    expect(createAnnotationRequestSchema.safeParse({ ...region, finding: 'deviation', findingGroupId: GROUP }).success).toBe(true)
    expect(createAnnotationRequestSchema.safeParse({ ...point, finding: 'not_read' }).success).toBe(false)
    expect(createAnnotationRequestSchema.safeParse({ ...point, findingGroupId: GROUP }).success).toBe(false)
    expect(createAnnotationRequestSchema.safeParse({ ...point, finding: 'broken' }).success).toBe(false)
    expect(annotationProposalSchema.safeParse({ ...region, finding: 'undecidable' }).success).toBe(true)
    expect(updateAnnotationRequestSchema.safeParse({ finding: 'met' }).success).toBe(true)
    expect(createAnnotationRequestSchema.safeParse({ ...region, finding: 'deviation', subject: 'Room 0.12' }).success).toBe(true)
    expect(createAnnotationRequestSchema.safeParse({ ...region, subject: 'Room 0.12' }).success).toBe(false)
  })

  it('takes a link label from the agent only with a finding, and never beside a group', () => {
    const propose = (proposal: object) =>
      internalAnnotationRequestSchema.safeParse({ op: 'propose', proposals: [proposal] }).success
    expect(propose({ ...region, finding: 'deviation', link: 'balcony-east' })).toBe(true)
    expect(propose({ ...region, link: 'balcony-east' })).toBe(false)
    expect(propose({ ...region, finding: 'deviation', link: 'balcony-east', findingGroupId: GROUP })).toBe(false)
  })
})

describe('the group of a finding', () => {
  it('is minted for a new finding that names none, and kept when one is named', () => {
    expect(findingOf({ finding: 'deviation' }).findingGroupId).toMatch(/^[0-9a-f-]{36}$/)
    expect(findingOf({ finding: 'deviation', findingGroupId: GROUP })).toEqual({ finding: 'deviation', findingGroupId: GROUP })
  })

  it('is nothing for an ordinary annotation', () => {
    expect(findingOf({})).toEqual({ finding: null, findingGroupId: null })
  })

  it('is the same for one link label within one conversation, and another in the next', () => {
    const a = findingLinkGroupId('org_1', 'conv_1', 'balcony-east')
    expect(findingLinkGroupId('org_1', 'conv_1', ' Balcony-East ')).toBe(a)
    expect(findingLinkGroupId('org_1', 'conv_2', 'balcony-east')).not.toBe(a)
    expect(findingLinkGroupId('org_2', 'conv_1', 'balcony-east')).not.toBe(a)
  })
})

describe('changing what a mark found (annotation-update)', () => {
  const plain = { shape: 'point' as const, finding: null, findingGroupId: null }
  const found = { shape: 'region' as const, finding: 'undecidable' as const, findingGroupId: GROUP }

  it('changes nothing when the request names no finding', () => {
    expect(findingChanges(found, {})).toEqual({})
  })

  it('moves a finding to another state and keeps its group', () => {
    expect(findingChanges(found, { finding: 'deviation' })).toEqual({ finding: 'deviation', findingGroupId: GROUP })
  })

  it('makes a finding an ordinary annotation again, dropping its group', () => {
    expect(findingChanges(found, { finding: null })).toEqual({ finding: null, findingGroupId: null, findingSubject: null })
  })

  it('joins a finding to the group of the same finding on another document', () => {
    const other = '7d1b2c3e-0000-4000-8000-000000000009'
    expect(findingChanges(found, { findingGroupId: other })).toMatchObject({ finding: 'undecidable', findingGroupId: other })
  })

  it('makes an ordinary mark a finding with a group of its own', () => {
    expect(findingChanges(plain, { finding: 'met' })).toMatchObject({ finding: 'met' })
    expect(findingChanges(plain, { finding: 'met' }).findingGroupId).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('refuses a state the place cannot carry, and a group without a finding', () => {
    expect(() => findingChanges(plain, { finding: 'not_read' })).toThrow(UnprocessableError)
    expect(() => findingChanges(plain, { findingGroupId: GROUP })).toThrow(UnprocessableError)
  })
})

describe('the review’s filter by finding', () => {
  it('shows everything but what was met by default', () => {
    expect(showsUnderFindingFilter({ finding: null }, 'all')).toBe(true)
    expect(showsUnderFindingFilter({ finding: 'deviation' }, 'all')).toBe(true)
    expect(showsUnderFindingFilter({ finding: 'met' }, 'all')).toBe(false)
  })

  it('shows only the findings of the chosen state, and no ordinary annotation', () => {
    expect(showsUnderFindingFilter({ finding: 'met' }, 'met')).toBe(true)
    expect(showsUnderFindingFilter({ finding: 'not_read' }, 'deviation')).toBe(false)
    expect(showsUnderFindingFilter({ finding: null }, 'undecidable')).toBe(false)
  })
})
