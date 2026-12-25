import { factKey, intakeFact } from '@/lib/project-intake/fact-keys'
import { projectIntakeDefinitionV1 } from '@/lib/project-profile/intake-definition'
import { answersFromProfile } from '@/lib/project-profile/intake-profile'
import type { ProjectAssumption, ProjectProfile } from '@/lib/project-profile/types'

export function debriefFactKey(profile: ProjectProfile, name: string): string | null {
  const scope = intakeFact(name).scope
  if (scope === 'project') return factKey(name)
  if (scope !== 'building') return null
  const buildings = answersFromProfile(profile, projectIntakeDefinitionV1).buildings
  return buildings.length === 1 ? factKey(name, { building: buildings[0].id }) : null
}

export interface DebriefSuggestion {
  key: string
  assumption: ProjectAssumption
}

export function debriefSuggestion(profile: ProjectProfile | null, name: string): DebriefSuggestion | null {
  const key = profile ? debriefFactKey(profile, name) : null
  if (!profile || !key) return null
  const assumption = profile.assumptions[key]
  return assumption?.source === 'agent_suggested' && assumption.value !== null ? { key, assumption } : null
}
