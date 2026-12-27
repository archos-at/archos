/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { skillsHrefFor } from './skills-moved'

describe('an automation link that meant a skill (ADR-0203)', () => {
  it('lands on the project’s skills section', () => {
    expect(skillsHrefFor('p1', { tab: 'skills' })).toBe('/app/projects/p1/settings/skills')
    expect(skillsHrefFor('p1', { skill: 'my-way' })).toBe('/app/projects/p1/settings/skills?skill=my-way')
    expect(skillsHrefFor('p1', { tab: 'tasks', skill: 'my-way' })).toBe('/app/projects/p1/settings/skills?skill=my-way')
  })

  it('leaves every task link where it is', () => {
    expect(skillsHrefFor('p1', {})).toBeNull()
    expect(skillsHrefFor('p1', { tab: 'tasks' })).toBeNull()
    expect(skillsHrefFor('p1', { tab: 'jobs' })).toBeNull()
  })
})
