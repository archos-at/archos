import { describe, expect, it } from 'vitest'
import {
  DOCUMENT_ROLES,
  canonicalDocumentRole,
  DOCUMENT_ROLE_DEFINITIONS,
  isDocumentRole,
  isScopeInstanceValid,
  LEGACY_DOCUMENT_ROLES,
  recommendedRoles,
} from './document-roles'

describe('roles written before the English names', () => {
  it('maps every legacy role onto a role of the vocabulary and leaves the rest alone', () => {
    for (const [legacy, mapped] of Object.entries(LEGACY_DOCUMENT_ROLES)) {
      expect(isDocumentRole(mapped), legacy).toBe(true)
      expect(canonicalDocumentRole(legacy)).toBe(mapped)
    }
    expect(Object.keys(LEGACY_DOCUMENT_ROLES)).toHaveLength(DOCUMENT_ROLES.length)
    expect(canonicalDocumentRole('site_plan')).toBe('site_plan')
    expect(canonicalDocumentRole('nonsense')).toBe('nonsense')
    expect(canonicalDocumentRole(7)).toBe(7)
  })
})

describe('the role registry', () => {
  it('covers exactly the declared vocabulary, in the same order', () => {
    expect(DOCUMENT_ROLE_DEFINITIONS.map((d) => d.role)).toEqual([...DOCUMENT_ROLES])
  })

  it('gives every role a non-empty German label', () => {
    for (const definition of DOCUMENT_ROLE_DEFINITIONS) {
      expect(definition.label.trim(), definition.role).not.toBe('')
    }
  })
})

describe('scope instances', () => {
  it('accepts the Bebauungsplan with no instance, since no plot ids exist yet', () => {
    expect(isScopeInstanceValid('development_plan', null)).toBe(true)
    expect(isScopeInstanceValid('development_plan', 'gs1')).toBe(false)
  })

  it('refuses a building role with no building, which would match every building', () => {
    expect(isScopeInstanceValid('existing_plans', 'bldg2')).toBe(true)
    expect(isScopeInstanceValid('existing_plans', null)).toBe(false)
    expect(isScopeInstanceValid('existing_plans', '')).toBe(false)
  })
})

describe('recommendedRoles', () => {
  it('pushes the Bebauungsplan once the project says one exists', () => {
    expect(recommendedRoles({})).not.toContain('development_plan')
    expect(recommendedRoles({ B2: 'yes' })).toContain('development_plan')
    expect(recommendedRoles({ B2: 'no' })).not.toContain('development_plan')
  })

  it('reads a building condition from the building it was asked about', () => {
    const answers = { 'C2@bldg1': 'existing', 'C2@bldg2': 'new_build' }
    expect(recommendedRoles(answers, 'bldg1')).toContain('existing_plans')
    expect(recommendedRoles(answers, 'bldg2')).not.toContain('existing_plans')
  })

  it('pushes the Schadstoffgutachten only when the project includes a demolition', () => {
    expect(recommendedRoles({ A5: ['new_build'] })).not.toContain('expert_report_pollutants')
    expect(recommendedRoles({ A5: ['new_build', 'demolition'] })).toContain('expert_report_pollutants')
  })

  it('never pushes a role that states no condition', () => {
    const everything = recommendedRoles({ B2: 'yes', A5: ['Abbruch'], 'C2@bldg1': 'existing' }, 'bldg1')
    expect(everything).not.toContain('preliminary_design_study')
    expect(everything).not.toContain('other_project_basis')
  })
})
