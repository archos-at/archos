import { describe, expect, it } from 'vitest'
import type { Project } from '@/lib/db/schema/projects'
import { toOverviewProject } from './overview-project'

const project = (phase: string) =>
  ({ id: 'p', name: 'Lacknergasse', status: 'active', profile: { facts: { project_phase: { value: phase } }, assumptions: {} } }) as unknown as Project

describe('toOverviewProject', () => {
  it('names the phase as the setup does, never by its stored token', () => {
    expect(toOverviewProject(project('construction')).phase).toBe('Ausführung')
    expect(toOverviewProject(project('something_unknown')).phase).toBeNull()
  })
})
