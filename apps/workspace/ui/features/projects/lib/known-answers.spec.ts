import { describe, expect, test } from 'vitest'
import type { ProjectProfile } from '@/lib/project-profile/types'
import { answersKnownFromProject } from './known-answers'

const typedAddress: ProjectProfile = {
  facts: {},
  goals: {},
  unknowns: [],
  assumptions: {
    site_address: {
      value: 'Hauptstraße 12, 1070 Wien',
      status: 'unconfirmed',
      reason: 'typed',
      source: 'onboarding_default',
      updatedAt: '2026-12-28T10:00:00.000Z',
    },
  },
}

describe('what the brief starts with', () => {
  test('is the name and the address the project was created with', () => {
    expect(answersKnownFromProject('Wohnhaus', typedAddress)).toEqual({ A1: 'Wohnhaus', A2_adr: 'Hauptstraße 12, 1070 Wien' })
  })

  test('is nothing where the project knows nothing', () => {
    expect(answersKnownFromProject(undefined, null)).toEqual({})
  })
})
