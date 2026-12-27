/**
 * @vitest-environment node
 *
 * Search's copy of each project's facts: what is copied (exactly what the
 * similarity reads), how (every document of the project is declared again,
 * and the declaration carries the facts), and that a failure never reaches
 * the person whose save triggered it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project } from '@/lib/db/schema/projects'
import { makeProject } from '@/test-utils/db-fixtures'

const findProjectInOrg = vi.fn()
vi.mock('@/lib/projects/repository', () => ({
  findProjectInOrg: (...args: unknown[]) => findProjectInOrg(...args),
}))
const declareShelf = vi.fn(async (..._args: unknown[]) => true)
vi.mock('@/lib/documents/declare-changed', () => ({
  declareShelf: (...args: unknown[]) => declareShelf(...args),
}))

import {
  PROJECT_FACTS_LIMITS,
  projectFactsForIngest,
  projectFactsOf,
  similarityBoostOf,
  syncProjectFacts,
} from './project-facts-mirror'
import { SIMILARITY_WEIGHTS, similarityFacts } from './similarity'

const profile = (facts: Record<string, unknown>, assumptions: Record<string, unknown> = {}) =>
  ({
    facts: Object.fromEntries(Object.entries(facts).map(([key, value]) => [key, { value, source: 'user_confirmed' }])),
    goals: {},
    unknowns: [],
    assumptions,
  }) as unknown as Project['profile']

const HOLZBAU_WIEN = profile({
  federal_state: 'Wien',
  'building_class@bldg1': 4,
  'construction_method@bldg1': ['timber'],
  'uses@bldg1': ['residential', 'open'],
  work_type: 'new_build',
})

beforeEach(() => {
  vi.clearAllMocks()
  declareShelf.mockResolvedValue(true)
})

describe('what is copied', () => {
  it('is exactly what the similarity reads: tokens, every building, „offen“ left out', () => {
    expect(projectFactsOf(HOLZBAU_WIEN)).toEqual({
      federal_state: 'vienna',
      building_class: [4],
      construction_method: ['timber'],
      uses: ['residential'],
      work_type: ['new_build'],
    })
    const facts = similarityFacts(HOLZBAU_WIEN)
    expect(projectFactsOf(HOLZBAU_WIEN).building_class).toEqual([...facts.building_class])
  })

  it('takes the agent’s suggestion where no fact is confirmed, as the similarity does', () => {
    const suggested = profile({}, { 'construction_method@bldg1': { value: ['massivbau'], source: 'agent_suggested' } })
    expect(projectFactsOf(suggested).construction_method).toEqual(['massivbau'])
  })
})

describe('what the Python tier accepts (`ProjectFacts` in `models/requests.py`)', () => {
  const MALFORMED = profile({
    federal_state: 'x'.repeat(81),
    'building_class@bldg1': 'Fluchtniveau 8 m → GK4',
    'building_class@bldg2': 0,
    'building_class@bldg3': 6,
    'construction_method@bldg1': Array.from({ length: 25 }, (_, n) => `bauweise${n}`),
    'uses@bldg1': [...Array.from({ length: 45 }, (_, n) => `nutzung${n}`), 'y'.repeat(81)],
    work_type: ['new_build', 'z'.repeat(81)],
  })

  it('keeps a building class of 1 to 5 only, tokens of at most 80 characters, and lists the Python tier’s length', () => {
    const facts = projectFactsOf(MALFORMED)
    expect(facts.federal_state).toBeNull()
    expect(facts.building_class).toEqual([4])
    expect(facts.construction_method).toHaveLength(PROJECT_FACTS_LIMITS.construction_method)
    expect(facts.uses).toHaveLength(PROJECT_FACTS_LIMITS.uses)
    expect(facts.uses).not.toContain('y'.repeat(81))
    expect(facts.work_type).toEqual(['new_build'])
    expect(PROJECT_FACTS_LIMITS).toEqual({ token: 80, building_class: 20, construction_method: 20, uses: 40, work_type: 20 })
  })

  it('sends the same bounded facts as the boost, and no boost when nothing valid is left', () => {
    expect(similarityBoostOf(MALFORMED)?.facts).toEqual(projectFactsOf(MALFORMED))
    expect(similarityBoostOf(profile({ 'building_class@bldg1': 7, federal_state: 'x'.repeat(90) }))).toBeNull()
  })
})

describe('the boost', () => {
  it('carries the current project’s facts and every similarity weight, in the Python tier’s names', () => {
    const boost = similarityBoostOf(HOLZBAU_WIEN)
    expect(boost?.facts).toEqual(projectFactsOf(HOLZBAU_WIEN))
    expect(boost?.weights).toEqual({
      federal_state: SIMILARITY_WEIGHTS.federalState,
      building_class: SIMILARITY_WEIGHTS.buildingClass,
      building_class_adjacent: SIMILARITY_WEIGHTS.buildingClassAdjacent,
      construction_method: SIMILARITY_WEIGHTS.constructionMethod,
      use: SIMILARITY_WEIGHTS.use,
      use_max: SIMILARITY_WEIGHTS.useMax,
      work_type: SIMILARITY_WEIGHTS.workType,
    })
  })

  it('is null for a project with no fact to share', () => {
    expect(similarityBoostOf(profile({}))).toBeNull()
    expect(similarityBoostOf(null)).toBeNull()
  })
})

describe('syncProjectFacts', () => {
  it('declares every document of the project again: the declaration carries its facts and status', async () => {
    expect(await syncProjectFacts('org_1', 'p1')).toBe(true)

    expect(declareShelf).toHaveBeenCalledWith({ kind: 'project', projectId: 'p1' }, 'org_1', 'project facts')
  })

  it('says the file service was not told, and never throws at the save that triggered it', async () => {
    declareShelf.mockResolvedValueOnce(false)

    expect(await syncProjectFacts('org_1', 'p1')).toBe(false)
  })
})

describe('projectFactsForIngest', () => {
  it('is the project as it is now, and null outside a project or when it cannot be read', async () => {
    findProjectInOrg.mockResolvedValue(makeProject({ id: 'p1', status: 'paused', profile: HOLZBAU_WIEN }))
    expect(await projectFactsForIngest('p1', 'org_1')).toEqual({ facts: projectFactsOf(HOLZBAU_WIEN), status: 'paused' })
    expect(await projectFactsForIngest(null, 'org_1')).toBeNull()
    findProjectInOrg.mockRejectedValueOnce(new Error('db down'))
    expect(await projectFactsForIngest('p1', 'org_1')).toBeNull()
  })
})
