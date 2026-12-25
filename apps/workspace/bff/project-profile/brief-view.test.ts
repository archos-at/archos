/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'

import { profileFactNames } from '@/lib/project-intake/fact-names'
import { buildProjectBriefView } from './brief-view'
import { projectIntakeDefinitionV1 } from './intake-definition'
import {
  normalizeProfilePatchOperations,
  pruneResolvedAssumptions,
  pruneResolvedUnknowns,
} from './patch-engine'
import type { ProjectProfile } from './types'

const NOW = '2026-07-08T00:00:00.000Z'

function fact(value: ProjectProfile['facts'][string]['value']): ProjectProfile['facts'][string] {
  return { value, confidence: 'confirmed', source: 'onboarding', updatedAt: NOW }
}

describe('buildProjectBriefView', () => {
  const profile: ProjectProfile = {
    facts: {
      project_name: fact('Wohnhaus Lerchenfelder'),
      federal_state: fact('vienna'),
      work_type: fact(['new_build']),
      'building_name@bldg1': fact('Haupthaus'),
      'building_type@bldg1': fact('building'),
      'storeys_above_ground@bldg1': fact(5),
      custom_agent_fact: fact('brandschutzkonzept liegt vor'),
    },
    goals: {},
    unknowns: ['escape_level_m@bldg1', 'escape_level_m@bldg1', 'federal_state'],
    assumptions: {
      zoning: {
        value: 'residential',
        status: 'unconfirmed',
        reason: 'Typical for the district per the uploaded plan.',
        source: 'agent_suggested',
        updatedAt: NOW,
      },
    },
  }

  it('groups facts by intake stage with question/option labels, in intake order', () => {
    const view = buildProjectBriefView(profile)
    expect(view.groups.map((g) => g.id)).toEqual(['A', 'C', 'other'])
    const a = view.groups.find((g) => g.id === 'A')!
    expect(a.facts).toEqual([
      expect.objectContaining({ key: 'federal_state', label: 'Bundesland', value: 'Wien' }),
      expect.objectContaining({
        key: 'work_type',
        label: 'Art des Vorhabens (Projekt gesamt)',
        value: 'Neubau',
      }),
    ])
    const c = view.groups.find((g) => g.id === 'C')!
    expect(c.facts).toEqual([
      expect.objectContaining({ key: 'building_type@bldg1', label: 'Bauwerkstyp · Haupthaus' }),
      expect.objectContaining({
        key: 'storeys_above_ground@bldg1',
        label: 'Anzahl oberirdischer Geschoße (Zielzustand) · Haupthaus',
        value: '5',
      }),
    ])
  })

  it('hides project_name and bauwerk_name structural keys, humanizes unknown keys', () => {
    const view = buildProjectBriefView(profile)
    const allKeys = view.groups.flatMap((g) => g.facts.map((f) => f.key))
    expect(allKeys).not.toContain('project_name')
    expect(allKeys).not.toContain('building_name@bldg1')
    const other = view.groups.find((g) => g.id === 'other')!
    expect(other.facts).toEqual([
      expect.objectContaining({
        label: 'Custom agent fact',
        value: 'brandschutzkonzept liegt vor',
      }),
    ])
  })

  it('dedupes unknowns, drops answered ones, resolves scoped labels', () => {
    const view = buildProjectBriefView(profile)
    expect(view.missing).toEqual([
      { key: 'escape_level_m@bldg1', label: 'Fluchtniveau (Zielzustand)' },
    ])
  })

  it('files every fact the intake writes under its stage, per use and per procedure too', () => {
    const { facts } = profileFactNames(projectIntakeDefinitionV1)
    const shown = facts.filter((entry) => entry.name !== 'building_name' && entry.name !== 'project_name')
    const view = buildProjectBriefView({ ...profile, facts: Object.fromEntries(shown.map((entry) => [entry.key, fact(1)])) })
    expect(view.groups.find((group) => group.id === 'other')).toBeUndefined()
    expect(view.groups.flatMap((group) => group.facts.map((entry) => entry.key)).sort()).toEqual(shown.map((entry) => entry.key).sort())
  })

  it('names the use a per-use fact is about', () => {
    const view = buildProjectBriefView({
      ...profile,
      facts: { 'building_name@bldg1': fact('Haupthaus'), 'dwelling_units@bldg1@residential': fact(12) },
    })
    expect(view.groups.find((group) => group.id === 'D')?.facts).toEqual([
      expect.objectContaining({ key: 'dwelling_units@bldg1@residential', label: 'Anzahl Wohneinheiten · Haupthaus · Wohnen', value: '12' }),
    ])
  })

  it('names the use of a building beside its question, with the unit and the words of the answer', () => {
    const { groups } = buildProjectBriefView({
      ...profile,
      facts: {
        'building_type@bldg1': fact('building'),
        'zone_area@bldg1@residential': fact(400),
        'zone_area@bldg1@office': fact(250),
        'residential_form@bldg1@residential': fact('care_home'),
      },
    })
    const uses = groups.find((group) => group.id === 'D')
    expect(uses?.facts.map(({ label, value }) => `${label}: ${value}`)).toEqual([
      'Fläche der Zone (BGF) · BW1 · Büro / Verwaltung: 250 m²',
      'Fläche der Zone (BGF) · BW1 · Wohnen: 400 m²',
      'Wohnform · BW1 · Wohnen: Heim',
    ])
    expect(groups.map((group) => group.id)).not.toContain('other')
  })
})

describe('normalizeProfilePatchOperations', () => {
  it('wraps a bare fact value with user_confirmed provenance', () => {
    const [op] = normalizeProfilePatchOperations(
      [{ op: 'add', path: '/facts/building_class', value: 'GK5' }],
      NOW
    )
    expect(op.value).toEqual({
      value: 'GK5',
      confidence: 'confirmed',
      source: 'user_confirmed',
      updatedAt: NOW,
    })
  })

  it('wraps a bare assumption value as unconfirmed agent_suggested', () => {
    const [op] = normalizeProfilePatchOperations(
      [{ op: 'add', path: '/assumptions/land_designation', value: 'bauland' }],
      NOW
    )
    expect(op.value).toEqual({
      value: 'bauland',
      status: 'unconfirmed',
      reason: '',
      source: 'agent_suggested',
      updatedAt: NOW,
    })
  })

  it('leaves complete objects, removes, deep paths and other sections untouched', () => {
    const ops = normalizeProfilePatchOperations(
      [
        { op: 'add', path: '/facts/land_designation', value: fact('bauland') },
        { op: 'remove', path: '/assumptions/land_designation' },
        { op: 'replace', path: '/facts/land_designation/value', value: 'freiland' },
        { op: 'add', path: '/unknowns/-', value: 'escape_level' },
      ],
      NOW
    )
    expect(ops[0].value).toEqual(fact('bauland'))
    expect(ops[1]).toEqual({ op: 'remove', path: '/assumptions/land_designation' })
    expect(ops[2].value).toBe('freiland')
    expect(ops[3].value).toBe('escape_level')
  })
})

describe('pruneResolvedUnknowns', () => {
  it('drops unknowns answered by a fact and dedupes, preserving open ones', () => {
    const profile: ProjectProfile = {
      facts: { building_class: fact('GK4') },
      goals: {},
      unknowns: ['building_class', 'escape_level', 'escape_level'],
      assumptions: {},
    }
    expect(pruneResolvedUnknowns(profile).unknowns).toEqual(['escape_level'])
  })
})

describe('pruneResolvedAssumptions', () => {
  const assumption = (value: string): ProjectProfile['assumptions'][string] => ({
    value,
    status: 'unconfirmed',
    reason: 'Defaulted for projects created before the location question existed.',
    source: 'onboarding_default',
    updatedAt: NOW,
  })

  it('drops an assumption once a confirmed fact exists under the same key', () => {
    const profile: ProjectProfile = {
      facts: { federal_state: fact('tyrol') },
      goals: {},
      unknowns: [],
      assumptions: { federal_state: assumption('vienna'), land_designation: assumption('bauland') },
    }

    const pruned = pruneResolvedAssumptions(profile)

    expect(pruned.assumptions).toEqual({ land_designation: assumption('bauland') })
  })
})
