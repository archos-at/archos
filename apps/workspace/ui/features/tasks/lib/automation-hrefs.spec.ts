// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { automationHrefs } from './automation-hrefs'

describe('automationHrefs', () => {
  it('places Empfohlen under the automation page and Skills in the project settings', () => {
    const hrefs = automationHrefs('p 1')
    expect(hrefs.tasks).toBe('/app/projects/p%201/automation')
    expect(hrefs.recommended).toBe('/app/projects/p%201/automation/recommended')
    expect(hrefs.skills).toBe('/app/projects/p%201/settings/skills')
    expect(hrefs.task('j-1')).toBe('/app/projects/p%201/automation?schedule=j-1')
    expect(hrefs.setUp('t-1')).toBe('/app/projects/p%201/automation/recommended?template=t-1')
  })

  it('keeps a preview inside its own base path', () => {
    const hrefs = automationHrefs('p1', '/dev/automation')
    expect(hrefs.recommended).toBe('/dev/automation/recommended')
    expect(hrefs.setUp('t-1')).toBe('/dev/automation/recommended?template=t-1')
  })
})
