/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { applyProjectProfilePatch } from './patch-engine'
import { salvageProjectProfile } from './salvage'
import { ProjectFactSchema, ProjectProfileSchema, type ProjectProfile } from './types'
import type { ProfileAlternative, ProfileEvidence } from './evidence-schema'

const NOW = '2026-10-14T09:00:00.000Z'

const PAGE: ProfileEvidence = {
  kind: 'document',
  fileName: 'EP_Schnitt_A-A.pdf',
  page: 2,
  quote: 'Fluchtniveau +10,85 m',
}

const DERIVED: ProfileEvidence = {
  kind: 'derivation',
  rule: 'building_class',
  citation: 'OIB-Richtlinien, Begriffsbestimmungen (Ausgabe 2023)',
  inputs: [{ key: 'escape_level_m@bldg1', value: 10.85, suggested: true }],
}

const OTHER: ProfileAlternative = {
  value: 11.2,
  evidence: [{ ...PAGE, page: 3, quote: 'FN 11,20 m' }],
  recordedAt: NOW,
}

describe('evidence on the profile', () => {
  it('drops a malformed evidence list and keeps the fact', () => {
    const parsed = ProjectFactSchema.safeParse({
      value: 4,
      confidence: 'confirmed',
      source: 'user_confirmed',
      updatedAt: NOW,
      evidence: [{ kind: 'document', fileName: 'EP.pdf', page: 0, quote: '' }],
      alternatives: 'not a list',
    })
    expect(parsed.success).toBe(true)
    expect(parsed.data?.value).toBe(4)
    expect(parsed.data?.evidence).toBeUndefined()
    expect(parsed.data?.alternatives).toBeUndefined()
  })

  it('loses nothing in the salvage for a malformed evidence: the profile parses whole', () => {
    const raw = {
      facts: {
        federal_state: {
          value: 'vienna',
          confidence: 'confirmed',
          source: 'onboarding',
          updatedAt: NOW,
          evidence: [{ kind: 'telepathy' }],
        },
      },
      goals: {},
      unknowns: [],
      assumptions: {},
    }
    const salvaged = salvageProjectProfile(raw)
    expect(salvaged.dropped).toEqual([])
    expect(salvaged.profile?.facts.federal_state?.value).toBe('vienna')
    expect(salvaged.profile?.facts.federal_state?.evidence).toBeUndefined()
  })

  it('survives a write through the patch engine, on facts and on assumptions', () => {
    const profile: ProjectProfile = ProjectProfileSchema.parse({
      facts: {
        'escape_level_m@bldg1': {
          value: 10.85,
          confidence: 'confirmed',
          source: 'user_confirmed',
          updatedAt: NOW,
          evidence: [PAGE],
          alternatives: [OTHER],
        },
      },
    })
    const next = applyProjectProfilePatch(profile, [
      {
        op: 'add',
        path: '/assumptions/building_class@bldg1',
        value: {
          value: 3,
          status: 'unconfirmed',
          reason: '',
          source: 'agent_suggested',
          updatedAt: NOW,
          evidence: [DERIVED],
        },
      },
    ])
    expect(next.facts['escape_level_m@bldg1']?.evidence).toEqual([PAGE])
    expect(next.facts['escape_level_m@bldg1']?.alternatives).toEqual([OTHER])
    expect(next.assumptions['building_class@bldg1']?.evidence).toEqual([DERIVED])

    const again = applyProjectProfilePatch(JSON.parse(JSON.stringify(next)) as ProjectProfile, [])
    expect(again).toEqual(next)
  })
})
