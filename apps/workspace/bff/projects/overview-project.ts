import type { Project } from '@/lib/db/schema/projects'
import type { Locale } from '@/i18n/config'
import { intakeDefinitionIn } from '@/lib/project-profile/intake-words'
import { questionForKey } from '@/lib/project-intake/needs'
import { matchesEveryWord } from '@/shared/utils/every-word'
import { projectSearchText } from './project-search'
import { projectCity, projectFactText } from './site-address'

/** A project as the shell carries it: the picker reads id, name and status, the overview the rest. */
export interface OverviewProject extends Pick<Project, 'id' | 'name' | 'status' | 'profileUpdatedAt' | 'createdAt'> {
  place: string | null
  phase: string | null
  searchText: string
}

export function phaseLabel(project: Project, locale: Locale = 'de'): string | null {
  const token = projectFactText(project, 'project_phase')
  const options = questionForKey(intakeDefinitionIn(locale), 'project_phase')?.question.options
  return options?.find((option) => option.value === token)?.label ?? null
}

export function toOverviewProject(project: Project): OverviewProject {
  return {
    id: project.id,
    name: project.name,
    status: project.status,
    profileUpdatedAt: project.profileUpdatedAt,
    createdAt: project.createdAt,
    place: projectCity(project),
    phase: phaseLabel(project),
    searchText: projectSearchText(project),
  }
}

export function overviewMatchesQuery(project: Pick<OverviewProject, 'searchText'>, query: string): boolean {
  return matchesEveryWord([project.searchText], query)
}
