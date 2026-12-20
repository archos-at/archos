/**
 * @vitest-environment node
 */
import { describe, expect, test } from 'vitest'
import { settingsSectionHref, visibleSettingsSections } from './settings-sections'

describe('visibleSettingsSections', () => {
  test('a project admin sees every section, in reading order', () => {
    expect(visibleSettingsSections({ manageMembers: true, manageBudget: true })).toEqual([
      'overview',
      'members',
      'memory',
      'usage',
      'documents',
      'design',
      'references',
    ])
  })

  test('the project’s skills are a section wherever the skills feature is on (ADR-0203)', () => {
    expect(visibleSettingsSections({ manageMembers: false, manageBudget: false, showSkills: true })).toEqual([
      'overview',
      'memory',
      'skills',
      'documents',
      'design',
      'references',
    ])
  })

  test('a viewer is offered no section whose API would refuse them', () => {
    expect(visibleSettingsSections({ manageMembers: false, manageBudget: false })).toEqual([
      'overview',
      'memory',
      'documents',
      'design',
      'references',
    ])
  })
})

describe('settingsSectionHref', () => {
  test('The Overview owns the bare settings route, the rest nest under it', () => {
    expect(settingsSectionHref('p1', 'overview')).toBe('/app/projects/p1/settings')
    expect(settingsSectionHref('p1', 'usage')).toBe('/app/projects/p1/settings/usage')
  })
})
