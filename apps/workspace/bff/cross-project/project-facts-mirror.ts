import 'server-only'
import { declareShelf } from '@/lib/documents/declare-changed'
import { projectShelf } from '@/lib/documents/shelf'
import type { Project } from '@/lib/db/schema/projects'
import { findProjectInOrg } from '@/lib/projects/repository'
import { toProjectStatus, type ProjectStatus } from '@/lib/projects/project-status'
import { SIMILARITY_WEIGHTS, similarityFacts } from './similarity'

export interface ProjectFactsWire {
  federal_state: string | null
  building_class: number[]
  construction_method: string[]
  uses: string[]
  work_type: string[]
}

export interface ProjectFactsUpdateWire {
  facts: ProjectFactsWire
  status: ProjectStatus
}

const WEIGHT_WIRE_NAMES: { readonly [K in keyof typeof SIMILARITY_WEIGHTS]: string } = {
  federalState: 'federal_state',
  buildingClass: 'building_class',
  buildingClassAdjacent: 'building_class_adjacent',
  constructionMethod: 'construction_method',
  use: 'use',
  useMax: 'use_max',
  workType: 'work_type',
}

export interface SearchBoostWire {
  facts: ProjectFactsWire
  weights: Record<string, number>
}

type Profile = Project['profile'] | null

export const PROJECT_FACTS_LIMITS = {
  token: 80,
  building_class: 20,
  construction_method: 20,
  uses: 40,
  work_type: 20,
} as const

function wireTokens(values: readonly string[], max: number): string[] {
  return values.filter((value) => value.length <= PROJECT_FACTS_LIMITS.token).slice(0, max)
}

export function projectFactsOf(profile: Profile): ProjectFactsWire {
  const facts = similarityFacts(profile)
  const limits = PROJECT_FACTS_LIMITS
  return {
    federal_state: facts.federal_state && facts.federal_state.length <= limits.token ? facts.federal_state : null,
    building_class: facts.building_class.slice(0, limits.building_class),
    construction_method: wireTokens(facts.construction_method, limits.construction_method),
    uses: wireTokens(facts.uses, limits.uses),
    work_type: wireTokens(facts.work_type, limits.work_type),
  }
}

export function projectFactsUpdateOf(project: Pick<Project, 'profile' | 'status'>): ProjectFactsUpdateWire {
  return { facts: projectFactsOf(project.profile), status: toProjectStatus(project.status) }
}

export function similarityBoostOf(profile: Profile): SearchBoostWire | null {
  const facts = projectFactsOf(profile)
  const empty =
    facts.federal_state === null &&
    facts.building_class.length + facts.construction_method.length + facts.uses.length + facts.work_type.length === 0
  if (empty) return null
  const weights = Object.fromEntries(
    (Object.keys(WEIGHT_WIRE_NAMES) as Array<keyof typeof SIMILARITY_WEIGHTS>).map((key) => [
      WEIGHT_WIRE_NAMES[key],
      SIMILARITY_WEIGHTS[key],
    ])
  )
  return { facts, weights }
}

export function syncProjectFacts(organizationId: string, projectId: string): Promise<boolean> {
  return declareShelf(projectShelf(projectId), organizationId, 'project facts')
}

export async function projectFactsForIngest(
  projectId: string | null | undefined,
  organizationId: string
): Promise<ProjectFactsUpdateWire | null> {
  if (!projectId) return null
  try {
    const project = await findProjectInOrg(projectId, organizationId)
    return project ? projectFactsUpdateOf(project) : null
  } catch {
    return null
  }
}
