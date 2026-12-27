import type { Project } from '@/lib/db/schema/projects'
import { nameKey } from '@/lib/search/query-syntax'
import { slipsWithin } from '@/lib/search/spelling'
import type { ListProjectsQuery, ProjectSummary } from './project-wire'
import { projectFactText, projectSiteAddress } from './site-address'

const MOST_SIMILAR = 5

export interface SimilarProjects {
  readonly result: readonly []
  readonly note: string
  readonly similar: readonly ProjectSummary[]
}

export function toProjectSummary(project: Project): ProjectSummary {
  return {
    id: project.id,
    name: project.name,
    status: project.status,
    projectName: projectFactText(project, 'project_name'),
    siteAddress: projectSiteAddress(project),
    createdAt: project.createdAt,
    pausedAt: project.pausedAt,
    closedAt: project.closedAt,
  }
}

const namesOf = ({ name, projectName }: ProjectSummary): string[] => (projectName === null ? [name] : [name, projectName])

const wordsIn = (name: string): string[] => nameKey(name).split(/[^\p{L}\p{N}]+/u)

function lettersInCommon(typed: string, known: readonly string[]): number {
  return known.reduce((most, word) => {
    const slips = slipsWithin(typed, word)
    return slips === null ? most : Math.max(most, typed.length - slips)
  }, 0)
}

function nearestByName(projects: readonly ProjectSummary[], wanted: string): ProjectSummary[] {
  const typed = wordsIn(wanted)
  const near = projects.map((project) => {
    const known = namesOf(project).flatMap(wordsIn)
    return { project, letters: typed.reduce((sum, word) => sum + lettersInCommon(word, known), 0) }
  })
  const most = Math.max(0, ...near.map(({ letters }) => letters))
  return near
    .filter(({ letters }) => letters > 0 && letters * 2 >= most)
    .sort((a, b) => b.letters - a.letters)
    .slice(0, MOST_SIMILAR)
    .map(({ project }) => project)
}

export function projectsView(openProjects: Project[], query: ListProjectsQuery): ProjectSummary[] | Project[] | SimilarProjects {
  const wanted = query.nameContains?.toLowerCase()
  const matching = openProjects.filter((project) => !wanted || namesOf(toProjectSummary(project)).some((name) => name.toLowerCase().includes(wanted)))
  const similar = wanted && matching.length === 0 ? nearestByName(openProjects.map(toProjectSummary), wanted) : []
  if (similar.length > 0) {
    return { result: [], note: `No project name contains ${JSON.stringify(query.nameContains)}. These names are similar, not matches.`, similar }
  }
  return query.view === 'full' ? matching : matching.map(toProjectSummary)
}
