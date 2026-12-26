// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { INTAKE_READY } from '@/app/dev/_fixtures/project-intake'
import type { IntakeView, Suggestion } from '@/lib/project-intake/types'
import { askedContradictions, classifyingContradictions } from './contradictions'

const contested = (key: string, decisive = false): Suggestion => ({
  key,
  baseKey: key,
  buildingId: null,
  label: key,
  value: 'A',
  display: 'A',
  state: 'contested',
  evidence: [],
  alternatives: [{ value: 'B', evidence: [], recordedAt: '2026-12-22T09:00:00.000Z' }],
  decisive,
})

const NAME = contested('project_name')
const CLIENT = contested('client_name')
const PLACE = contested('municipality')
const STOREYS = contested('storeys_above_ground', true)

const view = (contradictions: Suggestion[], listed: Suggestion[] = contradictions): IntakeView => ({
  ...INTAKE_READY,
  derivations: [],
  contradictions,
  groups: [{ stage: 'A', title: 'Projekt', items: listed }],
})
const keys = (items: Suggestion[]): string[] => items.map((item) => item.key)

describe('classifyingContradictions', () => {
  it('asks the place first, then what decides the class, and leaves the rest to its row in the profile', () => {
    expect(keys(classifyingContradictions(view([NAME, STOREYS, CLIENT, PLACE])))).toEqual(['municipality', 'storeys_above_ground'])
  })

  it('asks one without a row of its own too, since nothing else could settle it', () => {
    expect(keys(classifyingContradictions(view([NAME, CLIENT], [CLIENT])))).toEqual(['project_name'])
  })
})

describe('askedContradictions', () => {
  it('names three at most on the finished profile, the weightiest first', () => {
    const others = ['a', 'b', 'c'].map((key) => contested(key))
    expect(keys(askedContradictions(view([...others, STOREYS, PLACE])))).toEqual(['municipality', 'storeys_above_ground', 'a'])
  })
})
