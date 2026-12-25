/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { applyProjectProfilePatch, confirmAcceptedFacts, emptyProjectProfile, isPatchAlreadyApplied, normalizeProfilePatchOperations } from './patch-engine'
import type { ProjectProfile, ProjectProfilePatchOperation } from './types'

const fact = (at: string, userId = 'user_1') => ({
  value: 4,
  confidence: 'confirmed' as const,
  source: 'user_confirmed' as const,
  updatedAt: at,
  evidence: [{ kind: 'person' as const, userId, at }],
  alternatives: [{ value: 5, evidence: [{ kind: 'person' as const, userId, at }], recordedAt: at }],
})

const profile = (entry: ReturnType<typeof fact>): ProjectProfile => ({
  facts: { 'storeys_above_ground@bldg1': entry },
  goals: {},
  unknowns: [],
  assumptions: {},
})

const write = (entry: ReturnType<typeof fact>): ProjectProfilePatchOperation[] => [
  { op: 'add', path: '/facts/storeys_above_ground@bldg1', value: entry },
]

describe('isPatchAlreadyApplied', () => {
  it('counts the same decision written a moment later as already applied', () => {
    const stored = profile(fact('2026-10-14T09:00:00.000Z'))
    expect(isPatchAlreadyApplied(stored, write(fact('2026-10-14T09:00:05.000Z')))).toBe(true)
  })

  it('still sees a different person, or a different value, as a change', () => {
    const stored = profile(fact('2026-10-14T09:00:00.000Z'))
    expect(isPatchAlreadyApplied(stored, write(fact('2026-10-14T09:00:00.000Z', 'user_2')))).toBe(false)
    expect(isPatchAlreadyApplied(stored, write({ ...fact('2026-10-14T09:00:00.000Z'), value: 3 }))).toBe(false)
  })
})

describe('confirmAcceptedFacts', () => {
  const ACCEPTED = '2026-12-24T10:00:00.000Z'
  const confirmed = { confidence: 'confirmed', source: 'user_confirmed', updatedAt: ACCEPTED }
  const accept = (...patch: ProjectProfilePatchOperation[]) =>
    applyProjectProfilePatch(emptyProjectProfile(), confirmAcceptedFacts(patch, ACCEPTED))

  it('makes a plain value the agent proposed a fact the accepting person confirmed then', () => {
    expect(accept({ op: 'add', path: '/facts/escape_level_m@bldg1', value: 25 }).facts['escape_level_m@bldg1']).toEqual({
      value: 25,
      ...confirmed,
    })
  })

  it('takes who confirmed it and when from the acceptance, never from the agent, and keeps what the fact carries', () => {
    const evidence = [{ kind: 'person' as const, userId: 'user_1', at: '2026-01-01T00:00:00.000Z' }]
    expect(accept({ op: 'add', path: '/facts/storeys_above_ground@bldg1', value: { value: 6, confidence: 'confirmed' } }).facts['storeys_above_ground@bldg1']).toEqual({
      value: 6,
      ...confirmed,
    })
    expect(
      accept({
        op: 'replace',
        path: '/facts/storeys_above_ground@bldg1',
        value: { value: 6, confidence: 'confirmed', source: 'onboarding', updatedAt: '2020-01-01T00:00:00.000Z', evidence },
      }).facts['storeys_above_ground@bldg1']
    ).toEqual({ value: 6, ...confirmed, evidence })
  })

  it('confirms a changed value of a stored fact, and leaves what is no fact alone', () => {
    const stored = applyProjectProfilePatch(emptyProjectProfile(), [
      { op: 'add', path: '/facts/federal_state', value: { value: 'vienna', confidence: 'confirmed', source: 'onboarding', updatedAt: '2026-01-01T00:00:00.000Z' } },
    ])
    const patch: ProjectProfilePatchOperation[] = [
      { op: 'replace', path: '/facts/federal_state/value', value: 'tyrol' },
      { op: 'add', path: '/goals/primary', value: 'permit' },
      { op: 'add', path: '/unknowns/-', value: 'use_units@bldg1' },
      { op: 'remove', path: '/facts/site_address' },
    ]
    const next = applyProjectProfilePatch(stored, confirmAcceptedFacts(patch, ACCEPTED))
    expect(next.facts.federal_state).toEqual({ value: 'tyrol', ...confirmed })
    expect(confirmAcceptedFacts(patch, ACCEPTED).slice(-3)).toEqual(patch.slice(1))
  })

  it('is the acceptance alone: a caller writing its own fact through the patch engine keeps its source', () => {
    const onboarding = { value: 3, confidence: 'confirmed' as const, source: 'onboarding' as const, updatedAt: '2026-01-01T00:00:00.000Z' }
    const patch: ProjectProfilePatchOperation[] = [{ op: 'add', path: '/facts/storeys_above_ground@bldg1', value: onboarding }]
    expect(normalizeProfilePatchOperations(patch, ACCEPTED)).toEqual(patch)
  })
})
