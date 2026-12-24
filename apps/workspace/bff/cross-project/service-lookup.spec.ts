/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project } from '@/lib/db/schema/projects'


const state = vi.hoisted(() => ({
  reachable: [] as Project[],
  restrictedFolders: true,
  recorded: [] as Array<{ projectIds: readonly string[]; folderIds: readonly string[] }>,
  recordedFor: [] as string[],
}))

vi.mock('./audience-reach', () => ({
  audienceReach: vi.fn(async () => ({ projects: state.reachable, restrictedFolders: state.restrictedFolders, version: 7, ownProjectId: null })),
  personReach: vi.fn(async () => ({ projects: state.reachable, restrictedFolders: true, version: null, ownProjectId: null })),
}))
vi.mock('@/lib/conversations/cross-project-use', () => ({
  recordCrossProjectHandOut: vi.fn(
    async (_party: unknown, handOut: { projectIds: string[]; folderIds: string[] }, searchedFor: string) => {
      state.recorded.push(handOut)
      state.recordedFor.push(searchedFor)
    }
  ),
}))

import { NotFoundError } from '@/lib/api/errors'
import { listLookupProjects, readProjectBrief } from './service'
import { crossProjectListRequestSchema } from './types'
import { audienceReach, personReach } from './audience-reach'
import { caller, project } from './service.fixtures'

beforeEach(() => {
  vi.clearAllMocks()
  state.reachable = [project(1), project(2), project(3)]
  state.restrictedFolders = true
  state.recorded = []
  state.recordedFor = []
})

describe('listLookupProjects', () => {
  it('lists the reachable projects with their address and period, finds by name or address, and records them', async () => {
    state.reachable = [
      project(1, { profile: { facts: { site_address: { value: 'Hauptstraße 3, Graz', confidence: 'confirmed', source: 'onboarding', updatedAt: '' } }, goals: {}, unknowns: [], assumptions: {} } }),
      project(2),
    ]
    const [one, two] = state.reachable

    const all = await listLookupProjects(caller(two.id), crossProjectListRequestSchema.parse({}))
    expect(all.projects.map((found) => [found.name, found.address, found.current, found.collection])).toEqual([
      ['Projekt 1', 'Hauptstraße 3, Graz', false, 'proj_1'],
      ['Projekt 2', null, true, 'proj_2'],
    ])
    expect(all.projects[0].period).toEqual({ start: '2026-02-15', end: null })
    expect(state.recorded).toEqual([{ projectIds: [one.id], folderIds: [] }])

    const graz = await listLookupProjects(caller(), crossProjectListRequestSchema.parse({ query: 'graz' }))
    expect(graz).toMatchObject({ total: 1 })
  })

  it('filters by period and status, cuts to the limit while counting the rest, and records only what it lists', async () => {
    const result = await listLookupProjects(
      caller(),
      crossProjectListRequestSchema.parse({ from: '2026-03-01', status: 'active', limit: 1 })
    )

    expect(result.total).toBe(3)
    expect(result.projects).toHaveLength(1)
    expect(state.recorded).toEqual([{ projectIds: [state.reachable[0].id], folderIds: [] }])
    expect((await listLookupProjects(caller(), crossProjectListRequestSchema.parse({ status: 'closed' }))).total).toBe(0)
  })
})

describe('readProjectBrief', () => {
  it('names no contradiction where another project’s address was only spelled in two ways', async () => {
    const NOW = '2026-11-01T00:00:00.000Z'
    const withAlternative = (value: string) => ({
      facts: {},
      goals: {},
      unknowns: [],
      assumptions: {
        site_address: {
          value: 'Lacknergasse 12, 1180 Wien',
          status: 'unconfirmed' as const,
          reason: 'r',
          source: 'agent_suggested' as const,
          updatedAt: NOW,
          alternatives: [{ value, evidence: [], recordedAt: NOW }],
        },
      },
    })
    state.reachable = [
      project(1, { profile: withAlternative('1180 Wien, Lacknergasse 12') }),
      project(2, { profile: withAlternative('Lacknergasse 14, 1180 Wien') }),
    ]
    const facts = async (index: number) => (await readProjectBrief(caller(), { projectId: state.reachable[index].id })).facts
    expect(await facts(0)).toContain('site_address=')
    expect(await facts(0)).not.toContain('contested:')
    expect(await facts(1)).toContain('contested:')
  })

  it('reads the confirmed facts and the summary of a project in reach, and records it', async () => {
    state.reachable = [
      project(1, {
        profile: { facts: { construction_method: { value: 'timber', confidence: 'confirmed', source: 'onboarding', updatedAt: '' } }, goals: {}, unknowns: [], assumptions: {} },
        profileDisplay: { title: 'P1', summary: 'Ein Holzbau in Graz.', keyFacts: [], missingInfo: [] },
      }),
    ]

    const brief = await readProjectBrief(caller(), { projectId: state.reachable[0].id })

    expect(brief.summary).toBe('Ein Holzbau in Graz.')
    expect(brief.facts).toContain('construction_method=timber')
    expect(brief.project.collection).toBe('proj_1')
    expect(state.recorded).toEqual([{ projectIds: [state.reachable[0].id], folderIds: [] }])
  })

  it('is a not-found for a project out of reach, and records nothing', async () => {
    await expect(readProjectBrief(caller(), { projectId: project(9).id })).rejects.toBeInstanceOf(NotFoundError)
    expect(state.recorded).toEqual([])
  })
})

describe('the filing day a listed project carries, the day its base knowledge reads the editions that applied', () => {
  const at = (value: string, source: 'agent_suggested' | 'onboarding_default' = 'agent_suggested') => ({
    value,
    status: 'unconfirmed' as const,
    reason: 'Aus den Unterlagen',
    source,
    updatedAt: '',
  })
  const withFact = (value: string) => ({ value, confidence: 'confirmed' as const, source: 'user_confirmed' as const, updatedAt: '' })

  it('is confirmed when a person set it, on find and on the brief', async () => {
    state.reachable = [project(1, { profile: { facts: { 'filed_on@p1': withFact('2019-03-14') }, goals: {}, unknowns: [], assumptions: {} } })]

    const found = await listLookupProjects(caller(), crossProjectListRequestSchema.parse({}))
    const brief = await readProjectBrief(caller(), { projectId: state.reachable[0].id })

    expect(found.projects[0].filedOn).toEqual({ value: '2019-03-14', confirmed: true })
    expect(brief.project.filedOn).toEqual({ value: '2019-03-14', confirmed: true })
  })

  it('is unconfirmed when only the documents suggest it, and a fact still wins over a suggestion', async () => {
    state.reachable = [
      project(1, { profile: { facts: {}, goals: {}, unknowns: [], assumptions: { 'filed_on@p1': at('2015-09-02') } } }),
      project(2, {
        profile: {
          facts: { 'filed_on@p1': withFact('2019-03-14') },
          goals: {},
          unknowns: [],
          assumptions: { 'filed_on@p1': at('2015-09-02') },
        },
      }),
    ]

    const found = await listLookupProjects(caller(), crossProjectListRequestSchema.parse({}))

    expect(found.projects.map((listed) => listed.filedOn)).toEqual([
      { value: '2015-09-02', confirmed: false },
      { value: '2019-03-14', confirmed: true },
    ])
  })

  it('is null when neither a person nor the documents give a day, and a wizard default is no evidence', async () => {
    state.reachable = [
      project(1, { profile: { facts: { 'filed_on@p1': withFact('not_yet') }, goals: {}, unknowns: [], assumptions: {} } }),
      project(2, { profile: { facts: {}, goals: {}, unknowns: [], assumptions: { 'filed_on@p1': at('2015-09-02', 'onboarding_default') } } }),
    ]

    const found = await listLookupProjects(caller(), crossProjectListRequestSchema.parse({}))
    const brief = await readProjectBrief(caller(), { projectId: state.reachable[1].id })

    expect(found.projects.map((listed) => listed.filedOn)).toEqual([null, null])
    expect(brief.project.filedOn).toBeNull()
  })
})

describe('the hand-out a lookup names for the agent', () => {
  it('names the other projects a listing handed out, and restricts when one of them is running', async () => {
    state.reachable = [project(1, { status: 'closed' }), project(2), project(3, { status: 'closed' })]
    const [closed, running, current] = state.reachable

    const found = await listLookupProjects(caller(current.id), crossProjectListRequestSchema.parse({}))
    const closedOnly = await listLookupProjects(caller(current.id), crossProjectListRequestSchema.parse({ status: 'closed' }))

    expect(found.handOut).toEqual({ collections: [closed.collectionName, running.collectionName], restricting: true })
    expect(closedOnly.handOut).toEqual({ collections: [closed.collectionName], restricting: false })
  })

  it('names the brief’s project unless it is the conversation’s own, which hands nothing out', async () => {
    const [running, own] = state.reachable

    expect((await readProjectBrief(caller(), { projectId: running.id })).handOut).toEqual({
      collections: [running.collectionName],
      restricting: true,
    })
    expect((await readProjectBrief(caller(own.id), { projectId: own.id })).handOut).toEqual({ collections: [], restricting: false })
  })

  it('reaches as the person and records nothing when no conversation asks', async () => {
    const person = { ...caller(), conversationId: null }

    const found = await listLookupProjects(person, crossProjectListRequestSchema.parse({}))
    await readProjectBrief(person, { projectId: state.reachable[0].id })

    expect(found.total).toBe(3)
    expect(personReach).toHaveBeenCalledTimes(2)
    expect(audienceReach).not.toHaveBeenCalled()
    expect(state.recorded).toEqual([])
  })
})
