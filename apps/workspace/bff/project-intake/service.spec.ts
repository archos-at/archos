// @disk-inputs: ../../configs/knowledge-packs/at-setup.json
/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/project-intake/setup-records', async () => ({
  readSetupRecords: async () => (await import('@/lib/project-intake/at-setup.fixtures')).AT_SETUP_RECORDS,
}))
vi.mock('@/lib/annotations/annotation-views', () => ({ directoryNames: async () => new Map() }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('@/lib/db/tenant-context', async (original) => ({
  ...(await original<typeof import('@/lib/db/tenant-context')>()),
  withTenant: (_scope: unknown, run: () => unknown) => run(),
}))
vi.mock('@/lib/projects/project-starters', () => ({ getProjectStarters: vi.fn(async () => null) }))
vi.mock('./repository', () => ({
  addIntakeDismissed: vi.fn(),
  claimIntakeReading: vi.fn(),
  completeProjectIntake: vi.fn(),
  endIntakeReading: vi.fn(),
  findProjectIntake: vi.fn(),
  findProjectIntakeByJobId: vi.fn(),
  findIntakeProposals: vi.fn(),
  replaceIntakeProposals: vi.fn(),
  requestIntakeRerun: vi.fn(),
  setIntakeReadingFiles: vi.fn(),
  setIntakeSetupStep: vi.fn(),
}))
vi.mock('@/lib/projects/repository', () => ({ findProjectInOrg: vi.fn(), findProjectProfileInOrg: vi.fn() }))
vi.mock('@/lib/projects/service', () => ({ setProjectStatus: vi.fn() }))
const { contextForPage } = vi.hoisted(() => ({ contextForPage: vi.fn() }))
vi.mock('@/lib/base-knowledge/context/service', () => ({ contextForPage }))
const contextWith = (state: 'core' | 'not_entitled') => ({
  gate: { state, reason: null, leaves: [] },
  packs: [],
  chains: {},
  date: '2026-11-10',
  procedures: [],
  uses: [],
  text: null,
  retrieval: { countries: state === 'core' ? ['AT'] : [] },
})
vi.mock('@/lib/project-profile/profile-service', () => ({ patchProjectProfile: vi.fn() }))
vi.mock('@/lib/project-experience/readable-files', () => ({ extractableDocuments: vi.fn() }))
vi.mock('@/lib/upload-screening/service', () => ({
  maskChatText: vi.fn(async (_org: string, text: string) => ({ text: text.replaceAll('Max Mustermann', '[Name]') })),
  maskAnswerText: vi.fn(async (_org: string, text: string) => ({ text: text.replaceAll('Max Mustermann', '[Name]') })),
}))
vi.mock('@/lib/jobs/backend-client', async (original) => ({
  ...(await original<typeof import('@/lib/jobs/backend-client')>()),
  fetchBackendJobOutcome: vi.fn(),
}))
const captureServer = vi.fn()
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: (...args: unknown[]) => captureServer(...args) }))
vi.mock('@/lib/langfuse/decision-score', () => ({ recordDecisionScore: vi.fn(async () => undefined) }))
vi.mock('./attention', () => ({
  onIntakeReady: vi.fn(async () => undefined),
  onIntakeCompleted: vi.fn(async () => undefined),
}))
vi.mock('./run', () => ({ mintIntakeJobId: vi.fn(() => 'intake-job-2'), submitIntakeRun: vi.fn() }))
vi.mock('./trigger', () => ({ enqueueIntakeRead: vi.fn(async () => true) }))
vi.mock('./needs', async (importOriginal) => ({ ...(await importOriginal<typeof import('./needs')>()), computeNeeds: vi.fn() }))
vi.mock('./derivations', async (original) => ({
  ...(await original<typeof import('./derivations')>()),
  deriveBuildingClass: vi.fn(),
}))

import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import type { Project } from '@/lib/db/schema/projects'
import type { ProjectIntakeRow } from '@/lib/db/schema/project-intakes'
import { fetchBackendJobOutcome } from '@/lib/jobs/backend-client'
import { recordDecisionScore } from '@/lib/langfuse/decision-score'
import { extractableDocuments, type ExtractableDocument } from '@/lib/project-experience/readable-files'
import { patchProjectProfile, type PatchedProjectProfile } from '@/lib/project-profile/profile-service'
import type { ProjectProfile, ProjectProfilePatchOperation } from '@/lib/project-profile/types'
import { projectClosedError } from '@/lib/projects/project-status'
import { findProjectInOrg, findProjectProfileInOrg, type ProjectProfileState } from '@/lib/projects/repository'
import { getProjectStarters } from '@/lib/projects/project-starters'
import { setProjectStatus } from '@/lib/projects/service'
import { onIntakeCompleted, onIntakeReady } from './attention'
import { deriveBuildingClass } from './derivations'
import { computeNeeds } from './needs'
import {
  addIntakeDismissed,
  claimIntakeReading,
  completeProjectIntake,
  endIntakeReading,
  findIntakeProposals,
  findProjectIntake,
  findProjectIntakeByJobId,
  replaceIntakeProposals,
  requestIntakeRerun,
  setIntakeReadingFiles,
  setIntakeSetupStep,
} from './repository'
import { submitIntakeRun } from './run'
import {
  applyBuildingOperation,
  applyIntakeDecisions,
  completeIntake,
  finishIntakeReading,
  getIntakeView,
  intakeNeeds,
  MAX_WRITE_ATTEMPTS,
  recordIntakeValues,
  reportIntakeProgress,
  runIntakeReadSlice,
  saveSetupStep,
  settleIntakeOutcome,
  startIntakeRun,
  withdrawIntakeValues,
} from './service'
import { decideProposal, proposeIntakeBuilding } from './proposal-service'
import { enqueueIntakeRead } from './trigger'
import type { BuildingProposal, Need, RecordValue } from './types'

const ORG = 'org_1'
const PROJECT = '6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f'
const JOB = 'intake-job-1'
const NOW = '2026-10-14T09:00:00.000Z'
const DOC_A = '0b7c8f5e-1d1e-4c39-9d2c-3f0f6c1a2b3c'
const DOC_B = '1b7c8f5e-1d1e-4c39-9d2c-3f0f6c1a2b3c'

const SESSION = {
  userId: 'user_1',
  organizationId: ORG,
  organizationMembershipId: 'om_1',
  email: 'anna@example.test',
  name: 'Anna Berger',
  role: 'member',
  permissions: [],
} as Partial<AuthorizedSession> as AuthorizedSession

const intake = (overrides: Partial<ProjectIntakeRow> = {}): ProjectIntakeRow => ({
  id: 'intake-1',
  organizationId: ORG,
  projectId: PROJECT,
  createdBy: 'user_1',
  mode: 'active',
  description: 'Wohnhausanlage, Zubau',
  location: null,
  closing: null,
  status: 'reading',
  jobId: JOB,
  requestedBy: 'user_2',
  traceId: null,
  rerunRequested: false,
  documentsRead: [],
  dismissed: [],
  readingFiles: [],
  proposedBuildings: [],
  setupStep: null,
  counts: null,
  summary: null,
  startedAt: new Date(NOW),
  finishedAt: null,
  completedAt: null,
  completedBy: null,
  createdAt: new Date(NOW),
  updatedAt: new Date(NOW),
  ...overrides,
})

const need = (key: string, extra: Partial<Need> = {}): Need => ({
  key,
  baseKey: key.split('@')[0],
  buildingId: /@(bldg\d+)/.exec(key)?.[1] ?? null,
  label: key,
  type: 'text',
  foundIn: [],
  decisive: false,
  state: 'open',
  ...extra,
})

const emptyProfile = (): ProjectProfile => ({ facts: {}, goals: {}, unknowns: [], assumptions: {} })

const document = (overrides: Partial<ExtractableDocument> = {}): ExtractableDocument => ({
  documentId: DOC_A,
  fileName: 'Einreichplan.pdf',
  contentHash: 'sha256:aaa',
  updatedAt: new Date(NOW),
  status: 'completed',
  documentType: null,
  tags: [],
  pagesNotRead: null,
  ...overrides,
})

const value = (key: string, recorded: RecordValue['value'], extra: Partial<RecordValue['evidence']> = {}): RecordValue => ({
  key,
  value: recorded,
  evidence: { fileName: 'Einreichplan.pdf', page: 2, quote: 'Bauwerber: Max Mustermann, Gebäude', ...extra },
})

let profile: ProjectProfile

function useProfile(next: ProjectProfile) {
  profile = next
  vi.mocked(findProjectProfileInOrg).mockImplementation(
    async () => ({ profile, profileVersion: 1 }) as Partial<ProjectProfileState> as ProjectProfileState
  )
}

const written = (call = 0): ProjectProfilePatchOperation[] => vi.mocked(patchProjectProfile).mock.calls[call][2]
const op = (path: string, call = 0) => written(call).find((operation) => operation.path === path)

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-editor', closed: false, readsBecauseClosed: false })
  contextForPage.mockResolvedValue(contextWith('core'))
  vi.mocked(findProjectIntake).mockResolvedValue(intake())
  vi.mocked(findIntakeProposals).mockImplementation(async (organizationId, projectId) => {
    const row = await findProjectIntake(organizationId, projectId)
    return row && { row, stored: row.proposedBuildings }
  })
  vi.mocked(findProjectInOrg).mockResolvedValue({
    id: PROJECT,
    name: 'Wohnbau Seestraße',
    collectionName: 'proj_main',
  } as Partial<Project> as Project)
  vi.mocked(extractableDocuments).mockResolvedValue([document(), document({ documentId: DOC_B, fileName: 'Baubeschreibung.pdf', contentHash: null })])
  vi.mocked(computeNeeds).mockReturnValue([
    need('building_type@bldg1', { type: 'single_select', options: [{ token: 'building', label: 'Gebäude' }, { token: 'small', label: 'Klein' }] }),
    need('building_position@bldg1', { type: 'single_select' }),
    need('storeys_above_ground@bldg1', { type: 'number_tri', decisive: true }),
  ])
  vi.mocked(deriveBuildingClass).mockImplementation((_classification, inputs) =>
    inputs.storeys_above_ground === undefined
      ? { value: null, hochhaus: false, applicable: true, missing: ['storeys_above_ground'] }
      : { value: 3, hochhaus: false, applicable: true, missing: [] }
  )
  vi.mocked(patchProjectProfile).mockResolvedValue({} as Partial<PatchedProjectProfile> as PatchedProjectProfile)
  useProfile(emptyProfile())
})

describe('recordIntakeValues — what a value becomes', () => {
  it('refuses a job that is not the current reading, 409 stale-reading, before reading anything else', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(intake({ jobId: 'intake-job-0' }))
    const refused = recordIntakeValues(SESSION, PROJECT, JOB, [value('building_type@bldg1', 'building')])
    await expect(refused).rejects.toBeInstanceOf(ConflictError)
    await expect(refused).rejects.toMatchObject({ details: { reason: 'stale-reading' } })

    vi.mocked(findProjectIntake).mockResolvedValue(intake({ status: 'ready' }))
    await expect(recordIntakeValues(SESSION, PROJECT, JOB, [value('building_type@bldg1', 'building')])).rejects.toMatchObject({
      details: { reason: 'stale-reading' },
    })
    expect(patchProjectProfile).not.toHaveBeenCalled()
  })

  it('refuses outside the vocabulary, a dismissed value, a file outside the main collection and a key no question writes', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(intake({ dismissed: [{ key: 'building_position@bldg1', value: 'attached' }] }))

    const { results } = await recordIntakeValues(SESSION, PROJECT, JOB, [
      value('building_type@bldg1', 'hochhaus'),
      value('building_position@bldg1', 'attached'),
      value('building_type@bldg1', 'building', { fileName: 'Vertraulich/Honorar.pdf' }),
      value('nicht_im_assistenten', 'x'),
      value('building_type@bldg1', ''),
      value('building_type@bldg1', 'undecided'),
    ])

    expect(results).toEqual([
      { key: 'building_type@bldg1', outcome: 'refused', reason: 'vocabulary' },
      { key: 'building_position@bldg1', outcome: 'refused', reason: 'dismissed' },
      { key: 'building_type@bldg1', outcome: 'refused', reason: 'unreadable-file' },
      { key: 'nicht_im_assistenten', outcome: 'refused', reason: 'unknown-key' },
      { key: 'building_type@bldg1', outcome: 'refused', reason: 'vocabulary' },
      { key: 'building_type@bldg1', outcome: 'refused', reason: 'vocabulary' },
    ])
    expect(patchProjectProfile).not.toHaveBeenCalled()
  })

  it('refuses a key in a scope its question is not asked in, or on a building the profile does not describe', async () => {
    const { results } = await recordIntakeValues(SESSION, PROJECT, JOB, [
      value('federal_state@bldg1', 'vienna'),
      value('storeys_above_ground', 3),
      value('storeys_above_ground@bldg2', 3),
      value('dwelling_units@bldg1@office', 4),
      value('building_class@bldg1', 3),
    ])

    expect(results.map((result) => result.reason)).toEqual(['unknown-key', 'unknown-key', 'unknown-key', 'unknown-key', 'unknown-key'])
    expect(patchProjectProfile).not.toHaveBeenCalled()
  })

  it('takes a value whose question is not asked yet: the Wohnungen before the Nutzungen that open them, in any order', async () => {
    const { results } = await recordIntakeValues(SESSION, PROJECT, JOB, [
      value('dwelling_units@bldg1@residential', 12),
      value('uses@bldg1', ['residential']),
      value('escape_level_m@bldg1', 7.2),
    ])

    expect(results).toEqual([
      { key: 'dwelling_units@bldg1@residential', outcome: 'suggested' },
      { key: 'uses@bldg1', outcome: 'suggested' },
      { key: 'escape_level_m@bldg1', outcome: 'suggested' },
    ])
    expect(op('/assumptions/dwelling_units@bldg1@residential')?.value).toMatchObject({ value: 12, source: 'agent_suggested' })
  })

  it('records on every building the profile describes, and adds none', async () => {
    const fact = { value: 'building', confidence: 'confirmed', source: 'onboarding', updatedAt: NOW } as const
    useProfile({ ...emptyProfile(), facts: { 'building_type@bldg1': fact, 'building_type@bldg2': fact } })

    const { results } = await recordIntakeValues(SESSION, PROJECT, JOB, [value('storeys_above_ground@bldg2', 3), value('storeys_above_ground@bldg3', 2)])

    expect(results).toEqual([
      { key: 'storeys_above_ground@bldg2', outcome: 'suggested' },
      { key: 'storeys_above_ground@bldg3', outcome: 'refused', reason: 'unknown-key' },
    ])
  })

  it('writes a new value as a suggestion with its evidence, the quote masked before it is stored', async () => {
    const { results } = await recordIntakeValues(SESSION, PROJECT, JOB, [value('building_type@bldg1', 'building')])

    expect(results).toEqual([{ key: 'building_type@bldg1', outcome: 'suggested' }])
    expect(patchProjectProfile).toHaveBeenCalledTimes(1)
    expect(vi.mocked(patchProjectProfile).mock.calls[0][0]).toBe(SESSION)
    const suggestion = op('/assumptions/building_type@bldg1')?.value
    expect(suggestion).toMatchObject({
      value: 'building',
      status: 'unconfirmed',
      source: 'agent_suggested',
      reason: 'Einreichplan.pdf, S. 2: „Bauwerber: [Name], Gebäude"',
      evidence: [{ kind: 'document', fileName: 'Einreichplan.pdf', page: 2, quote: 'Bauwerber: [Name], Gebäude' }],
    })
    expect(JSON.stringify(written())).not.toContain('Mustermann')
  })

  it('corroborates a confirmed fact with the same value: its evidence grows, the fact stays', async () => {
    useProfile({
      ...emptyProfile(),
      facts: { 'building_position@bldg1': { value: 'freestanding', confidence: 'confirmed', source: 'onboarding', updatedAt: NOW } },
    })

    const { results } = await recordIntakeValues(SESSION, PROJECT, JOB, [value('building_position@bldg1', 'freestanding')])

    expect(results).toEqual([{ key: 'building_position@bldg1', outcome: 'corroborated' }])
    expect(op('/facts/building_position@bldg1')?.value).toMatchObject({
      value: 'freestanding',
      confidence: 'confirmed',
      evidence: [{ kind: 'document', fileName: 'Einreichplan.pdf' }],
    })
  })

  it('records a different value beside a confirmed fact as an alternative ON THE FACT, never over it, even when the key is no longer a need', async () => {
    useProfile({
      ...emptyProfile(),
      facts: { 'escape_level_m@bldg1': { value: 6.5, confidence: 'confirmed', source: 'user_confirmed', updatedAt: NOW } },
    })

    const { results } = await recordIntakeValues(SESSION, PROJECT, JOB, [value('escape_level_m@bldg1', 7.2)])

    expect(results).toEqual([{ key: 'escape_level_m@bldg1', outcome: 'contradiction' }])
    const fact = op('/facts/escape_level_m@bldg1')?.value as { value: number; alternatives: Array<{ value: number }> }
    expect(fact.value).toBe(6.5)
    expect(fact.alternatives).toEqual([
      expect.objectContaining({ value: 7.2, evidence: [expect.objectContaining({ kind: 'document' })] }),
    ])
    expect(op('/assumptions/escape_level_m@bldg1')).toBeUndefined()
  })

  it('records a different value beside an earlier suggestion as an alternative on the suggestion', async () => {
    useProfile({
      ...emptyProfile(),
      assumptions: {
        'building_type@bldg1': { value: 'small', status: 'unconfirmed', reason: 'x', source: 'agent_suggested', updatedAt: NOW },
      },
    })

    const { results } = await recordIntakeValues(SESSION, PROJECT, JOB, [value('building_type@bldg1', 'building')])

    expect(results).toEqual([{ key: 'building_type@bldg1', outcome: 'contradiction' }])
    expect(op('/assumptions/building_type@bldg1')?.value).toMatchObject({
      value: 'small',
      alternatives: [{ value: 'building' }],
    })
  })

  it('derives the building class when an input moved, as a suggestion with its derivation and inputs', async () => {
    useProfile({
      ...emptyProfile(),
      facts: {
        federal_state: { value: 'vienna', confidence: 'confirmed', source: 'onboarding', updatedAt: NOW },
        'building_type@bldg1': { value: 'building', confidence: 'confirmed', source: 'onboarding', updatedAt: NOW },
      },
    })

    await recordIntakeValues(SESSION, PROJECT, JOB, [value('storeys_above_ground@bldg1', 3)])

    const derived = op('/assumptions/building_class@bldg1')?.value as Record<string, unknown>
    expect(derived).toMatchObject({ value: 3, source: 'agent_suggested', status: 'unconfirmed' })
    expect(derived.evidence).toEqual([
      expect.objectContaining({
        kind: 'derivation',
        rule: 'building_class',
        inputs: expect.arrayContaining([
          { key: 'building_type@bldg1', value: 'building', suggested: false },
          { key: 'storeys_above_ground@bldg1', value: 3, suggested: true },
        ]),
      }),
    ])
  })

  it('derives no building class where the knowledge context withholds law, as classification-evaluate answers (ADR-0169)', async () => {
    contextForPage.mockResolvedValue(contextWith('not_entitled'))
    useProfile({
      ...emptyProfile(),
      facts: {
        federal_state: { value: 'vienna', confidence: 'confirmed', source: 'onboarding', updatedAt: NOW },
        'building_type@bldg1': { value: 'building', confidence: 'confirmed', source: 'onboarding', updatedAt: NOW },
      },
    })

    await recordIntakeValues(SESSION, PROJECT, JOB, [value('storeys_above_ground@bldg1', 3)])

    expect(op('/assumptions/building_class@bldg1')).toBeUndefined()
  })

  it.each([['placed outside Austria', 'de'], ['nothing places', null]])(
    'derives no building class for a project %s',
    async (_label, country) => {
      useProfile({
        ...emptyProfile(),
        facts: {
          ...(country ? { country: { value: country, confidence: 'confirmed' as const, source: 'onboarding' as const, updatedAt: NOW } } : {}),
          'building_type@bldg1': { value: 'building', confidence: 'confirmed', source: 'onboarding', updatedAt: NOW },
        },
      })

      await recordIntakeValues(SESSION, PROJECT, JOB, [value('storeys_above_ground@bldg1', 3)])

      expect(op('/assumptions/building_class@bldg1')).toBeUndefined()
    }
  )

  it('refuses the building class a document states, beside a confirmed class too: it is derived, never recorded', async () => {
    useProfile({
      ...emptyProfile(),
      facts: { 'building_class@bldg1': { value: 4, confidence: 'confirmed', source: 'user_confirmed', updatedAt: NOW } },
    })

    const { results } = await recordIntakeValues(SESSION, PROJECT, JOB, [value('building_class@bldg1', 1), value('building_class@bldg2', 1)])

    expect(results).toEqual([
      { key: 'building_class@bldg1', outcome: 'refused', reason: 'unknown-key' },
      { key: 'building_class@bldg2', outcome: 'refused', reason: 'unknown-key' },
    ])
    expect(patchProjectProfile).not.toHaveBeenCalled()
  })

  it('never derives over a confirmed building class: a different class becomes an alternative on the fact', async () => {
    useProfile({
      ...emptyProfile(),
      facts: {
        federal_state: { value: 'vienna', confidence: 'confirmed', source: 'onboarding', updatedAt: NOW },
        'building_class@bldg1': { value: 2, confidence: 'confirmed', source: 'user_confirmed', updatedAt: NOW },
      },
    })

    await recordIntakeValues(SESSION, PROJECT, JOB, [value('storeys_above_ground@bldg1', 3)])

    expect(op('/assumptions/building_class@bldg1')).toBeUndefined()
    expect(op('/facts/building_class@bldg1')?.value).toMatchObject({
      value: 2,
      alternatives: [{ value: 3, evidence: [expect.objectContaining({ kind: 'derivation' })] }],
    })
  })

  it('names the needs the values opened, decisive first, from the needs before and after the same write', async () => {
    vi.mocked(computeNeeds).mockImplementation((current) =>
      current.assumptions['building_type@bldg1']
        ? [
            need('storeys_above_ground@bldg1', { decisive: true }),
            need('building_type@bldg1', { state: 'suggested' }),
            need('building_position@bldg1'),
          ]
        : [need('building_type@bldg1', { decisive: true })]
    )

    const { opened } = await recordIntakeValues(SESSION, PROJECT, JOB, [value('building_type@bldg1', 'building')])

    expect(opened).toEqual([
      { key: 'storeys_above_ground@bldg1', decisive: true },
      { key: 'building_position@bldg1', decisive: false },
    ])
    expect(computeNeeds).toHaveBeenCalledWith(expect.anything(), expect.anything(), { mode: 'active', dismissed: [], records: expect.any(Array) })
  })

  it('plans again on the fresh profile after a lost optimistic lock', async () => {
    vi.mocked(patchProjectProfile)
      .mockRejectedValueOnce(new ConflictError('Conflict: profile was modified by another request'))
      .mockResolvedValueOnce({} as Partial<PatchedProjectProfile> as PatchedProjectProfile)

    const { results } = await recordIntakeValues(SESSION, PROJECT, JOB, [value('building_type@bldg1', 'building')])

    expect(results).toEqual([{ key: 'building_type@bldg1', outcome: 'suggested' }])
    expect(patchProjectProfile).toHaveBeenCalledTimes(2)
    expect(findProjectProfileInOrg).toHaveBeenCalledTimes(2)
  })

  it('writes only against the version it planned on, so nobody’s answer in between is overwritten', async () => {
    vi.mocked(findProjectProfileInOrg)
      .mockResolvedValueOnce({ profile, profileVersion: 7 } as Partial<ProjectProfileState> as ProjectProfileState)
      .mockResolvedValueOnce({ profile, profileVersion: 8 } as Partial<ProjectProfileState> as ProjectProfileState)
    vi.mocked(patchProjectProfile).mockRejectedValueOnce(new ConflictError('Conflict'))

    await recordIntakeValues(SESSION, PROJECT, JOB, [value('building_type@bldg1', 'building')])

    expect(vi.mocked(patchProjectProfile).mock.calls.map((call) => call[4])).toEqual([{ expectedVersion: 7 }, { expectedVersion: 8 }])
  })

  it(`gives up after ${MAX_WRITE_ATTEMPTS} lost locks and says so`, async () => {
    vi.mocked(patchProjectProfile).mockRejectedValue(new ConflictError('Conflict'))

    await expect(recordIntakeValues(SESSION, PROJECT, JOB, [value('building_type@bldg1', 'building')])).rejects.toBeInstanceOf(
      ConflictError
    )
    expect(patchProjectProfile).toHaveBeenCalledTimes(MAX_WRITE_ATTEMPTS)
  })
})

describe('withdrawIntakeValues — a reading takes back its own suggestion', () => {
  const suggested = (readingId?: string) => ({
    value: 'submission_planning',
    status: 'unconfirmed' as const,
    reason: 'x',
    source: 'agent_suggested' as const,
    updatedAt: NOW,
    ...(readingId ? { readingId } : {}),
  })

  it('removes this reading’s suggestion with what was found beside it, and remembers nothing as dismissed', async () => {
    useProfile({
      ...emptyProfile(),
      assumptions: { project_phase: { ...suggested(JOB), alternatives: [{ value: 'design', evidence: [], recordedAt: NOW }] } },
    })

    const { results } = await withdrawIntakeValues(SESSION, PROJECT, JOB, ['project_phase'])

    expect(results).toEqual([{ key: 'project_phase', outcome: 'withdrawn' }])
    expect(written()).toEqual([{ op: 'remove', path: '/assumptions/project_phase' }])
    expect(addIntakeDismissed).not.toHaveBeenCalled()
  })

  it('refuses a confirmed value, another reading’s suggestion, the derived class and a key with nothing suggested', async () => {
    useProfile({
      ...emptyProfile(),
      facts: { 'building_type@bldg1': { value: 'building', confidence: 'confirmed', source: 'user_confirmed', updatedAt: NOW } },
      assumptions: {
        project_phase: suggested('intake-job-0'),
        'building_class@bldg1': { ...suggested(), value: 3 },
        federal_state: { ...suggested(JOB), value: 'vienna', source: 'onboarding_default' },
      },
    })

    const { results } = await withdrawIntakeValues(SESSION, PROJECT, JOB, [
      'building_type@bldg1',
      'project_phase',
      'building_class@bldg1',
      'federal_state',
      'heat_supply@bldg1',
    ])

    expect(results).toEqual([
      { key: 'building_type@bldg1', outcome: 'refused', reason: 'confirmed' },
      { key: 'project_phase', outcome: 'refused', reason: 'not-this-reading' },
      { key: 'building_class@bldg1', outcome: 'refused', reason: 'not-this-reading' },
      { key: 'federal_state', outcome: 'refused', reason: 'not-this-reading' },
      { key: 'heat_supply@bldg1', outcome: 'refused', reason: 'nothing-suggested' },
    ])
    expect(patchProjectProfile).not.toHaveBeenCalled()
  })

  it('takes the derived class with a withdrawn input it was derived from', async () => {
    useProfile({
      ...emptyProfile(),
      facts: { 'building_type@bldg1': { value: 'building', confidence: 'confirmed', source: 'onboarding', updatedAt: NOW } },
      assumptions: {
        'storeys_above_ground@bldg1': { ...suggested(JOB), value: 3 },
        'building_class@bldg1': {
          ...suggested(),
          value: 3,
          evidence: [{ kind: 'derivation', rule: 'building_class', citation: 'OIB', inputs: [] }],
        },
      },
    })

    await withdrawIntakeValues(SESSION, PROJECT, JOB, ['storeys_above_ground@bldg1'])

    expect(op('/assumptions/storeys_above_ground@bldg1')).toEqual({ op: 'remove', path: '/assumptions/storeys_above_ground@bldg1' })
    expect(op('/assumptions/building_class@bldg1')).toEqual({ op: 'remove', path: '/assumptions/building_class@bldg1' })
  })

  it('leaves a withdrawn value free for a later reading, where a dismissed one stays refused', async () => {
    useProfile({ ...emptyProfile(), assumptions: { 'building_type@bldg1': { ...suggested(JOB), value: 'building' } } })
    await withdrawIntakeValues(SESSION, PROJECT, JOB, ['building_type@bldg1'])
    expect(addIntakeDismissed).not.toHaveBeenCalled()

    useProfile(emptyProfile())
    vi.mocked(findProjectIntake).mockResolvedValue(
      intake({ jobId: 'intake-job-2', dismissed: [{ key: 'building_position@bldg1', value: 'attached' }] })
    )
    const { results } = await recordIntakeValues(SESSION, PROJECT, 'intake-job-2', [
      value('building_type@bldg1', 'building'),
      value('building_position@bldg1', 'attached'),
    ])

    expect(results).toEqual([
      { key: 'building_type@bldg1', outcome: 'suggested' },
      { key: 'building_position@bldg1', outcome: 'refused', reason: 'dismissed' },
    ])
  })

  it('refuses a job that is not the current reading', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(intake({ jobId: 'intake-job-9' }))
    await expect(withdrawIntakeValues(SESSION, PROJECT, JOB, ['project_phase'])).rejects.toMatchObject({
      details: { reason: 'stale-reading' },
    })
    expect(patchProjectProfile).not.toHaveBeenCalled()
  })
})

describe('intakeNeeds', () => {
  it('answers the needs and the readable files not read in the bytes they hold now', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(
      intake({ documentsRead: [{ documentId: DOC_A, contentHash: 'sha256:aaa' }], location: null })
    )

    const answer = await intakeNeeds(SESSION, PROJECT, JOB)

    expect(answer.unreadFiles).toEqual(['Baubeschreibung.pdf'])
    expect(answer.needs.map((entry) => entry.key)).toContain('building_type@bldg1')
    expect(answer).toMatchObject({ description: 'Wohnhausanlage, Zubau', location: null, mode: 'active', previousSummary: null })
  })

  it('reads a document again when its bytes changed (a new Fassung)', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(
      intake({ documentsRead: [{ documentId: DOC_A, contentHash: 'sha256:old' }] })
    )
    expect((await intakeNeeds(SESSION, PROJECT, JOB)).unreadFiles).toEqual(['Einreichplan.pdf', 'Baubeschreibung.pdf'])
  })
})

describe('reportIntakeProgress — the files a running reading has opened', () => {
  it('stores the names once each, trimmed, for the current reading only', async () => {
    vi.mocked(setIntakeReadingFiles).mockImplementation(async (_org, _project, _job, names) =>
      intake({ readingFiles: [...names] })
    )

    const answer = await reportIntakeProgress(SESSION, PROJECT, JOB, ['Einreichplan.pdf', ' Einreichplan.pdf ', 'Schnitt.pdf'])

    expect(setIntakeReadingFiles).toHaveBeenCalledWith(ORG, PROJECT, JOB, ['Einreichplan.pdf', 'Schnitt.pdf'])
    expect(answer).toEqual({ filesOpened: 2 })
  })

  it('is stale for a reading that is not the intake’s current one, and when it ended meanwhile', async () => {
    await expect(reportIntakeProgress(SESSION, PROJECT, 'other-job', ['a.pdf'])).rejects.toMatchObject({
      details: { reason: 'stale-reading' },
    })
    expect(setIntakeReadingFiles).not.toHaveBeenCalled()

    vi.mocked(setIntakeReadingFiles).mockResolvedValue(null)
    await expect(reportIntakeProgress(SESSION, PROJECT, JOB, ['a.pdf'])).rejects.toMatchObject({
      details: { reason: 'stale-reading' },
    })
  })
})

describe('finishIntakeReading', () => {
  it('ends the reading ready with what it read by content, its counts, its masked summary and its trace, and tells the requester', async () => {
    vi.mocked(endIntakeReading).mockImplementation(async (_org, _project, _job, end) =>
      intake({ status: 'ready', documentsRead: end.documentsRead ?? [] })
    )

    const answer = await finishIntakeReading(SESSION, PROJECT, JOB, {
      summary: '  Zwei Pläne gelesen, Bauwerber Max Mustermann.  ',
      documentsRead: ['Einreichplan.pdf', 'Baubeschreibung.pdf', 'Unbekannt.pdf'],
      traceId: 'trace-1',
    })

    expect(answer).toEqual({ status: 'ready' })
    const end = vi.mocked(endIntakeReading).mock.calls[0][3]
    expect(end).toMatchObject({
      status: 'ready',
      summary: 'Zwei Pläne gelesen, Bauwerber [Name].',
      traceId: 'trace-1',
      counts: { documentsRead: 2, decisiveOpen: 1 },
    })
    expect(end.documentsRead).toEqual([
      { documentId: DOC_A, contentHash: 'sha256:aaa' },
      { documentId: DOC_B, contentHash: `updated:${NOW}` },
    ])
    expect(onIntakeReady).toHaveBeenCalledWith(
      expect.objectContaining({ recipientUserId: 'user_2', projectName: 'Wohnbau Seestraße', decisiveOpen: 1 })
    )
  })

  it('is stale when the reading ended meanwhile', async () => {
    vi.mocked(endIntakeReading).mockResolvedValue(null)
    await expect(
      finishIntakeReading(SESSION, PROJECT, JOB, { summary: '', documentsRead: [], traceId: null })
    ).rejects.toMatchObject({ details: { reason: 'stale-reading' } })
    expect(onIntakeReady).not.toHaveBeenCalled()
  })

  it('starts the rerun a trigger asked for meanwhile, as the same person', async () => {
    vi.mocked(endIntakeReading).mockResolvedValue(intake({ status: 'ready', rerunRequested: true }))
    vi.mocked(claimIntakeReading).mockResolvedValue(intake({ jobId: 'intake-job-2' }))
    vi.mocked(submitIntakeRun).mockResolvedValue('intake-job-2')

    const answer = await finishIntakeReading(SESSION, PROJECT, JOB, { summary: 'ok', documentsRead: [], traceId: null })

    expect(answer).toEqual({ status: 'reading' })
    expect(submitIntakeRun).toHaveBeenCalledWith(
      expect.objectContaining({ jobId: 'intake-job-2', userId: 'user_1', scope: 'new', trigger: 'upload' })
    )
  })
})

describe('startIntakeRun', () => {
  it('claims the reading under a minted job id first, then submits it as the reader', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(intake({ status: 'waiting', jobId: null }))
    vi.mocked(claimIntakeReading).mockResolvedValue(intake({ jobId: 'intake-job-2' }))
    vi.mocked(submitIntakeRun).mockResolvedValue('intake-job-2')

    const view = await startIntakeRun(SESSION, PROJECT, { scope: 'all' })

    expect(vi.mocked(claimIntakeReading).mock.calls[0][2]).toMatchObject({
      jobId: 'intake-job-2',
      requestedBy: 'user_1',
      forgetRead: true,
    })
    expect(submitIntakeRun).toHaveBeenCalledWith(
      expect.objectContaining({ collectionName: 'proj_main', jobId: 'intake-job-2', scope: 'all', trigger: 'click' })
    )
    expect(view.status).toBe('reading')
    expect(requireProjectAccess).toHaveBeenCalledWith(SESSION, PROJECT, ['project:memory:write', 'project:edit'])
  })

  it('records a rerun instead of a second reading while one runs', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(intake({ startedAt: new Date() }))
    vi.mocked(requestIntakeRerun).mockResolvedValue(intake({ rerunRequested: true }))

    await startIntakeRun(SESSION, PROJECT, { scope: 'new' })

    expect(requestIntakeRerun).toHaveBeenCalledWith(ORG, PROJECT)
    expect(claimIntakeReading).not.toHaveBeenCalled()
    expect(submitIntakeRun).not.toHaveBeenCalled()
  })

  it('refuses a closed project with a 409 the review can name', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValue(projectClosedError())
    await expect(startIntakeRun(SESSION, PROJECT, { scope: 'new' })).rejects.toMatchObject({
      status: 409,
      details: { reason: 'project-closed' },
    })
  })

  it('fails the reading when the backend refuses the submission, and says so', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(intake({ status: 'failed' }))
    vi.mocked(claimIntakeReading).mockResolvedValue(intake({ jobId: 'intake-job-2' }))
    vi.mocked(submitIntakeRun).mockRejectedValue(new Error('backend down'))
    vi.spyOn(console, 'error').mockImplementation(() => undefined)

    await expect(startIntakeRun(SESSION, PROJECT, { scope: 'new' })).rejects.toMatchObject({
      status: 503,
      details: { reason: 'submit-failed' },
    })
    expect(endIntakeReading).toHaveBeenCalledWith(ORG, PROJECT, 'intake-job-2', expect.objectContaining({ status: 'failed' }))
  })

  it('tells the requester when a reading an upload started could not be submitted: nobody was watching', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(intake({ status: 'ready' }))
    vi.mocked(claimIntakeReading).mockResolvedValue(intake({ jobId: 'intake-job-2', requestedBy: 'user_1' }))
    vi.mocked(endIntakeReading).mockResolvedValue(intake({ status: 'failed', jobId: 'intake-job-2', requestedBy: 'user_1' }))
    vi.mocked(submitIntakeRun).mockRejectedValue(new Error('backend down'))
    vi.spyOn(console, 'error').mockImplementation(() => undefined)

    await runIntakeReadSlice(SESSION, { projectId: PROJECT }).catch(() => undefined)

    expect(onIntakeReady).toHaveBeenCalledWith(expect.objectContaining({ recipientUserId: 'user_1', outcome: 'failed' }))
  })

  it('reads a past project no more once it is finished', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(
      intake({ status: 'completed', mode: 'closing', closing: { outcome: 'completed', endedOn: '2024-06' }, completedAt: new Date(), completedBy: 'u' })
    )
    await expect(startIntakeRun(SESSION, PROJECT, { scope: 'new' })).rejects.toMatchObject({
      details: { reason: 'intake-completed' },
    })
  })
})

describe('files that come after the setup is finished', () => {
  const finished = (overrides: Partial<ProjectIntakeRow> = {}) =>
    intake({ status: 'completed', completedAt: new Date(NOW), completedBy: 'user_1', finishedAt: new Date(NOW), ...overrides })
  const laterReading = () => finished({ startedAt: new Date(), finishedAt: null })

  it('are read after an upload, and the setup stays finished', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(finished())
    vi.mocked(claimIntakeReading).mockResolvedValue(finished({ jobId: 'intake-job-2', finishedAt: null }))
    vi.mocked(submitIntakeRun).mockResolvedValue('intake-job-2')
    await runIntakeReadSlice(SESSION, { projectId: PROJECT })
    expect(submitIntakeRun).toHaveBeenCalledWith(expect.objectContaining({ jobId: 'intake-job-2', scope: 'new', trigger: 'upload' }))
    expect((await startIntakeRun(SESSION, PROJECT, { scope: 'new' })).status).toBe('completed')
  })

  it('wait for the reading that runs, as before it was finished', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(laterReading())
    vi.mocked(requestIntakeRerun).mockResolvedValue(laterReading())
    await startIntakeRun(SESSION, PROJECT, { scope: 'new' })
    expect(requestIntakeRerun).toHaveBeenCalledWith(ORG, PROJECT)
    expect(submitIntakeRun).not.toHaveBeenCalled()
  })

  it('never overwrite what a person confirmed, and add what is new as a suggestion', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(laterReading())
    const confirmed = { value: 'small', confidence: 'confirmed' as const, source: 'onboarding' as const, updatedAt: NOW }
    useProfile({ ...emptyProfile(), facts: { 'building_type@bldg1': confirmed } })
    const { results } = await recordIntakeValues(SESSION, PROJECT, JOB, [value('building_type@bldg1', 'building'), value('storeys_above_ground@bldg1', 4)])
    expect(results.map((result) => result.outcome)).toEqual(['contradiction', 'suggested'])
    expect(op('/facts/building_type@bldg1')?.value).toMatchObject({ value: 'small' })
    expect(op('/assumptions/storeys_above_ground@bldg1')?.value).toMatchObject({ value: 4, source: 'agent_suggested' })
  })

  it('bring back no setup when they are read: no notice, and no second end of the setup', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(laterReading())
    vi.mocked(endIntakeReading).mockResolvedValue(finished())
    expect(await finishIntakeReading(SESSION, PROJECT, JOB, { summary: 'ok', documentsRead: [], traceId: null })).toEqual({ status: 'completed' })
    expect(onIntakeReady).not.toHaveBeenCalled()
    expect(captureServer).not.toHaveBeenCalled()
  })

  it('leave the project finished when reading them fails, and tell nobody to set it up again', async () => {
    vi.mocked(findProjectIntakeByJobId).mockResolvedValue(laterReading())
    vi.mocked(endIntakeReading).mockResolvedValue(finished())
    expect((await settleIntakeOutcome(ORG, JOB, 'failure'))?.status).toBe('completed')
    expect(endIntakeReading).toHaveBeenCalledWith(ORG, PROJECT, JOB, expect.objectContaining({ status: 'failed' }))
    expect(onIntakeReady).not.toHaveBeenCalled()
  })
})

describe('runIntakeReadSlice — the upload trigger as a BFF job', () => {
  it('starts a reading of what is new, at bulk priority', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(intake({ status: 'ready' }))
    vi.mocked(claimIntakeReading).mockResolvedValue(intake({ jobId: 'intake-job-2' }))
    vi.mocked(submitIntakeRun).mockResolvedValue('intake-job-2')

    const payload = { projectId: PROJECT }
    expect(await runIntakeReadSlice(SESSION, payload)).toEqual({ done: true, payload })
    expect(submitIntakeRun).toHaveBeenCalledWith(expect.objectContaining({ scope: 'new', trigger: 'upload' }))
  })

  it('ends quietly for an uploader who may not write the profile', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValue(new NotFoundError())
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    expect(await runIntakeReadSlice(SESSION, { projectId: PROJECT })).toMatchObject({ done: true })
    expect(submitIntakeRun).not.toHaveBeenCalled()
  })
})

describe('applyIntakeDecisions', () => {
  const suggested = (value: string | number, extra = {}) => ({
    value,
    status: 'unconfirmed' as const,
    reason: 'Einreichplan.pdf, S. 2: „…"',
    source: 'agent_suggested' as const,
    updatedAt: NOW,
    evidence: [{ kind: 'document' as const, fileName: 'Einreichplan.pdf', page: 2, quote: '3 Geschoße' }],
    ...extra,
  })

  beforeEach(() => {
    vi.mocked(findProjectIntake).mockResolvedValue(intake({ status: 'ready', traceId: 'trace-1' }))
    vi.mocked(addIntakeDismissed).mockResolvedValue(intake({ status: 'ready' }))
  })

  it('confirms a suggestion as a fact with its evidence, and scores it accepted on the reading’s trace', async () => {
    useProfile({ ...emptyProfile(), assumptions: { 'storeys_above_ground@bldg1': suggested(3) } })

    const { results, intake: view } = await applyIntakeDecisions(SESSION, PROJECT, [
      { key: 'storeys_above_ground@bldg1', action: 'confirm' },
    ])

    expect(results).toEqual([{ key: 'storeys_above_ground@bldg1', ok: true }])
    expect(op('/facts/storeys_above_ground@bldg1')?.value).toMatchObject({
      value: 3,
      confidence: 'confirmed',
      source: 'user_confirmed',
      evidence: [{ kind: 'person', userId: SESSION.userId }, { kind: 'document', fileName: 'Einreichplan.pdf' }],
    })
    expect(recordDecisionScore).toHaveBeenCalledWith(
      expect.objectContaining({ subject: 'intake_suggestion', decision: 'accepted', traceId: 'trace-1' })
    )
    expect(view.projectId).toBe(PROJECT)
  })

  it('confirms the chosen alternative instead', async () => {
    useProfile({
      ...emptyProfile(),
      assumptions: {
        'storeys_above_ground@bldg1': suggested(3, {
          alternatives: [{ value: 4, evidence: [{ kind: 'document', fileName: 'B.pdf', page: 1, quote: '4 G' }], recordedAt: NOW }],
        }),
      },
    })

    await applyIntakeDecisions(SESSION, PROJECT, [{ key: 'storeys_above_ground@bldg1', action: 'confirm', alternativeIndex: 0 }])

    expect(op('/facts/storeys_above_ground@bldg1')?.value).toMatchObject({ value: 4, evidence: [{ kind: 'person' }, { fileName: 'B.pdf' }] })
  })

  it('dismisses a suggestion, remembers the value, and scores it dismissed', async () => {
    useProfile({ ...emptyProfile(), assumptions: { 'building_type@bldg1': suggested('small') } })

    await applyIntakeDecisions(SESSION, PROJECT, [{ key: 'building_type@bldg1', action: 'dismiss' }])

    expect(op('/assumptions/building_type@bldg1')).toEqual({ op: 'remove', path: '/assumptions/building_type@bldg1' })
    expect(addIntakeDismissed).toHaveBeenCalledWith(ORG, PROJECT, [{ key: 'building_type@bldg1', value: 'small' }])
    expect(recordDecisionScore).toHaveBeenCalledWith(expect.objectContaining({ decision: 'dismissed' }))
  })

  it('writes an answer as a fact with the person as its evidence, and a key marked unknown into the unknowns', async () => {
    await applyIntakeDecisions(SESSION, PROJECT, [
      { key: 'storeys_above_ground@bldg1', action: 'answer', value: 4 },
      { key: 'escape_level_m@bldg1', action: 'unknown' },
    ])

    expect(op('/facts/storeys_above_ground@bldg1')?.value).toMatchObject({
      value: 4,
      source: 'user_confirmed',
      evidence: [{ kind: 'person', userId: 'user_1' }],
    })
    expect(op('/unknowns')).toEqual({ op: 'replace', path: '/unknowns', value: ['escape_level_m@bldg1'] })
    expect(recordDecisionScore).not.toHaveBeenCalled()
  })

  it('takes back a day a person gave, and marks it unknown when they no longer know it', async () => {
    const fact = { value: '2024-11-14', confidence: 'confirmed' as const, source: 'user_confirmed' as const, updatedAt: NOW }
    useProfile({ ...emptyProfile(), facts: { 'filed_on@p1': fact, 'decided_on@p1': { ...fact, value: 'pending' } } })

    await applyIntakeDecisions(SESSION, PROJECT, [
      { key: 'decided_on@p1', action: 'clear' },
      { key: 'filed_on@p1', action: 'clear' },
      { key: 'filed_on@p1', action: 'unknown' },
    ])

    expect(op('/facts/decided_on@p1')).toEqual({ op: 'remove', path: '/facts/decided_on@p1' })
    expect(op('/facts/filed_on@p1')).toEqual({ op: 'remove', path: '/facts/filed_on@p1' })
    expect(op('/unknowns')).toEqual({ op: 'replace', path: '/unknowns', value: ['filed_on@p1'] })
  })

  describe('the building class derived from what is answered', () => {
    const confirmed = (value: string | number) => ({ value, confidence: 'confirmed' as const, source: 'user_confirmed' as const, updatedAt: NOW })
    const derived = (value: number) =>
      suggested(value, { evidence: [{ kind: 'derivation' as const, rule: 'building_class', citation: '§ 2', inputs: [] }] })
    const byStoreys = (storeys: number, extra: Partial<ProjectProfile> = {}): ProjectProfile => ({
      ...emptyProfile(),
      facts: { federal_state: confirmed('vienna') },
      assumptions: { 'storeys_above_ground@bldg1': suggested(storeys), 'building_class@bldg1': derived(3) },
      ...extra,
    })

    beforeEach(() => {
      vi.mocked(deriveBuildingClass).mockImplementation((_classification, { storeys_above_ground: storeys }) => ({
        value: typeof storeys === 'number' ? (storeys > 3 ? 4 : 3) : null, hochhaus: false, applicable: true, missing: [],
      }))
    })

    it('follows an answer, and goes with the last value it was derived from', async () => {
      useProfile(byStoreys(3))

      await applyIntakeDecisions(SESSION, PROJECT, [{ key: 'storeys_above_ground@bldg1', action: 'answer', value: 4 }])
      expect(op('/assumptions/building_class@bldg1')?.value).toMatchObject({ value: 4, source: 'agent_suggested' })

      await applyIntakeDecisions(SESSION, PROJECT, [{ key: 'storeys_above_ground@bldg1', action: 'dismiss' }])
      expect(op('/assumptions/building_class@bldg1', 1)).toEqual({ op: 'remove', path: '/assumptions/building_class@bldg1' })
    })

    it('is not confirmed once the answers give none, and is taken off the review', async () => {
      useProfile({ ...byStoreys(3), assumptions: { 'building_class@bldg1': derived(3) } })

      const { results } = await applyIntakeDecisions(SESSION, PROJECT, [{ key: 'building_class@bldg1', action: 'confirm' }])

      expect(results).toEqual([{ key: 'building_class@bldg1', ok: false, reason: 'nothing-to-confirm' }])
      expect(written()).toEqual([{ op: 'remove', path: '/assumptions/building_class@bldg1' }])
    })

    it('is confirmed as it follows from the answers now, not as it was once stored', async () => {
      useProfile(byStoreys(4))

      await applyIntakeDecisions(SESSION, PROJECT, [
        { key: 'storeys_above_ground@bldg1', action: 'confirm' },
        { key: 'building_class@bldg1', action: 'confirm' },
      ])

      expect(op('/facts/building_class@bldg1')?.value).toMatchObject({ value: 4, source: 'user_confirmed' })
    })

    it('stands beside a class a person confirmed once an answer moves it, and only then', async () => {
      useProfile(byStoreys(4, { facts: { federal_state: confirmed('vienna'), 'building_class@bldg1': confirmed(3) }, assumptions: { 'storeys_above_ground@bldg1': suggested(4) } }))

      await applyIntakeDecisions(SESSION, PROJECT, [{ key: 'storeys_above_ground@bldg1', action: 'confirm' }])
      expect(op('/facts/building_class@bldg1')).toBeUndefined()

      await applyIntakeDecisions(SESSION, PROJECT, [{ key: 'storeys_above_ground@bldg1', action: 'answer', value: 3 }])
      expect(op('/facts/building_class@bldg1', 1)).toBeUndefined()

      useProfile(byStoreys(3, { facts: { federal_state: confirmed('vienna'), 'building_class@bldg1': confirmed(3) }, assumptions: {} }))
      await applyIntakeDecisions(SESSION, PROJECT, [{ key: 'storeys_above_ground@bldg1', action: 'answer', value: 4 }])
      expect(op('/facts/building_class@bldg1', 2)?.value).toMatchObject({ value: 3, alternatives: [{ value: 4 }] })
    })

    it('stays away once a person dismissed it, until an answer moves it', async () => {
      useProfile(byStoreys(3))

      await applyIntakeDecisions(SESSION, PROJECT, [{ key: 'building_class@bldg1', action: 'dismiss' }])

      expect(op('/assumptions/building_class@bldg1')).toEqual({ op: 'remove', path: '/assumptions/building_class@bldg1' })
    })
  })

  it('refuses a filing day that is not a calendar day', async () => {
    useProfile(emptyProfile())
    const { results } = await applyIntakeDecisions(SESSION, PROJECT, [{ key: 'filed_on@p1', action: 'answer', value: '14.11.2024' }])
    expect(results[0]).toMatchObject({ key: 'filed_on@p1', ok: false, reason: expect.stringMatching(/calendar day/) })
  })

  it('reports a decision that cannot apply and still applies the others', async () => {
    const { results } = await applyIntakeDecisions(SESSION, PROJECT, [
      { key: 'building_type@bldg1', action: 'confirm' },
      { key: 'building_type@bldg1', action: 'answer', value: 'hochhaus' },
      { key: 'building_type@bldg1', action: 'answer', value: 'building' },
    ])

    expect(results.map((result) => result.ok)).toEqual([false, false, true])
    expect(results[0].reason).toBe('nothing-to-confirm')
    expect(op('/facts/building_type@bldg1')?.value).toMatchObject({ value: 'building' })
  })

  it('needs profile write', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValue(new NotFoundError())
    await expect(applyIntakeDecisions(SESSION, PROJECT, [{ key: 'x', action: 'unknown' }])).rejects.toBeInstanceOf(NotFoundError)
    expect(patchProjectProfile).not.toHaveBeenCalled()
  })
})

describe('applyBuildingOperation', () => {
  const confirmed = (value: string) => ({ value, confidence: 'confirmed' as const, source: 'user_confirmed' as const, updatedAt: NOW })

  beforeEach(() => {
    vi.mocked(findProjectIntake).mockResolvedValue(intake({ status: 'ready' }))
  })

  it('adds a building through the profile’s patch door and answers its id and the review that lists it', async () => {
    useProfile({ ...emptyProfile(), facts: { 'building_type@bldg1': confirmed('building') } })
    vi.mocked(patchProjectProfile).mockImplementation(async () => {
      profile = { ...profile, facts: { ...profile.facts, 'building_name@bldg1': confirmed('Bauwerk 1'), 'building_name@bldg2': confirmed('Haus B') } }
      return {} as Partial<PatchedProjectProfile> as PatchedProjectProfile
    })

    const answer = await applyBuildingOperation(SESSION, PROJECT, { action: 'add', name: 'Haus B' })

    expect(answer.buildingId).toBe('bldg2')
    expect(op('/facts/building_name@bldg2')?.value).toMatchObject({ value: 'Haus B', confidence: 'confirmed' })
    expect(answer.intake.buildings).toEqual([
      { id: 'bldg1', name: 'Bauwerk 1' },
      { id: 'bldg2', name: 'Haus B' },
    ])
  })

  it('removes a building as remove operations on each of its keys', async () => {
    useProfile({
      ...emptyProfile(),
      facts: { 'building_type@bldg1': confirmed('building'), 'building_name@bldg2': confirmed('Haus B') },
      unknowns: ['escape_level_m@bldg2'],
    })

    await applyBuildingOperation(SESSION, PROJECT, { action: 'remove', buildingId: 'bldg2' })

    expect(written()).toEqual([
      { op: 'remove', path: '/facts/building_name@bldg2' },
      { op: 'replace', path: '/unknowns', value: [] },
    ])
  })

  it('answers 409 last-building for the last one and 404 for a building the profile does not describe, writing nothing', async () => {
    useProfile({ ...emptyProfile(), facts: { 'building_type@bldg1': confirmed('building') } })

    const last = applyBuildingOperation(SESSION, PROJECT, { action: 'remove', buildingId: 'bldg1' })
    await expect(last).rejects.toBeInstanceOf(ConflictError)
    await expect(last).rejects.toMatchObject({ details: { reason: 'last-building' } })
    await expect(
      applyBuildingOperation(SESSION, PROJECT, { action: 'rename', buildingId: 'bldg4', name: 'Turm' })
    ).rejects.toBeInstanceOf(NotFoundError)
    expect(patchProjectProfile).not.toHaveBeenCalled()
  })

  it('needs profile write', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValue(new NotFoundError())
    await expect(applyBuildingOperation(SESSION, PROJECT, { action: 'add' })).rejects.toBeInstanceOf(NotFoundError)
    expect(patchProjectProfile).not.toHaveBeenCalled()
  })
})

describe('a building the reading proposes', () => {
  const PROPOSAL_ID = 'proposal-0b7c8f5e-1d1e-4c39-9d2c-3f0f6c1a2b3c'
  const proposed = (overrides: Partial<BuildingProposal> = {}): BuildingProposal => ({
    id: PROPOSAL_ID,
    name: 'Haus B – Hofhaus',
    evidence: { kind: 'document', fileName: 'Baubeschreibung.pdf', page: 1, quote: 'Haus B – Hofhaus' },
    readingId: JOB,
    values: [
      {
        key: 'storeys_above_ground',
        value: 3,
        evidence: { kind: 'document', fileName: 'Baubeschreibung.pdf', page: 1, quote: '3 Obergeschoße' },
        reason: 'Baubeschreibung.pdf, S. 1: „3 Obergeschoße"',
      },
    ],
    ...overrides,
  })
  const confirmedFact = (value: string) => ({ value, confidence: 'confirmed' as const, source: 'user_confirmed' as const, updatedAt: NOW })
  const saved = (call = 0) => vi.mocked(replaceIntakeProposals).mock.calls[call][2]

  beforeEach(() => {
    vi.mocked(replaceIntakeProposals).mockImplementation(async (_org, _project, change) =>
      intake({ proposedBuildings: [...change.next], dismissed: [...(change.dismissed ?? [])] })
    )
  })

  it('is held on the intake with its quote and values, and writes nothing to the profile', async () => {
    useProfile({ ...emptyProfile(), facts: { 'building_type@bldg1': confirmedFact('building') } })

    const answer = await proposeIntakeBuilding(SESSION, PROJECT, JOB, {
      name: 'Haus B – Hofhaus',
      evidence: { fileName: 'Baubeschreibung.pdf', page: 1, quote: 'Haus B – Hofhaus, Max Mustermann' },
      values: [value('storeys_above_ground@bldg1', 3, { fileName: 'Baubeschreibung.pdf', page: 1 }), value('federal_state', 'vienna')],
    })

    expect(answer).toMatchObject({ outcome: 'proposed', buildingId: null })
    expect(answer.values).toEqual([
      { key: 'storeys_above_ground', outcome: 'held' },
      { key: 'federal_state', outcome: 'refused', reason: 'unknown-key' },
    ])
    expect(patchProjectProfile).not.toHaveBeenCalled()
    const [stored] = saved().next
    expect(stored).toMatchObject({
      id: answer.proposalId,
      name: 'Haus B – Hofhaus',
      readingId: JOB,
      evidence: { kind: 'document', fileName: 'Baubeschreibung.pdf', page: 1, quote: 'Haus B – Hofhaus, [Name]' },
      values: [{ key: 'storeys_above_ground', value: 3 }],
    })
    expect(saved().expected).toEqual([])
  })

  it('is held as well when files added after the setup are read', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(intake({ status: 'completed', mode: 'active' }))

    const answer = await proposeIntakeBuilding(SESSION, PROJECT, JOB, {
      name: 'Haus B',
      evidence: { fileName: 'Baubeschreibung.pdf', page: 1, quote: 'Haus B' },
      values: [],
    })

    expect(answer.outcome).toBe('proposed')
    expect(saved().next).toMatchObject([{ name: 'Haus B' }])
  })

  it('is refused as a stale reading from a run that is no longer the intake’s, before anything is stored', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(intake({ jobId: 'intake-job-0' }))

    await expect(
      proposeIntakeBuilding(SESSION, PROJECT, JOB, { name: 'Haus B', evidence: { fileName: 'Baubeschreibung.pdf', page: 1, quote: 'Haus B' }, values: [] })
    ).rejects.toMatchObject({ details: { reason: 'stale-reading' } })
    expect(replaceIntakeProposals).not.toHaveBeenCalled()
  })

  it('is not proposed again by the same reading once a person dismissed it', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(intake({ status: 'ready', proposedBuildings: [proposed()] }))

    const dismissed = await decideProposal(SESSION, PROJECT, { action: 'dismiss', proposalId: PROPOSAL_ID })

    expect(dismissed.buildingId).toBeNull()
    expect(saved()).toMatchObject({ next: [], dismissed: [{ key: 'building_proposal', value: 'Haus B – Hofhaus' }] })
    expect(dismissed.intake.proposedBuildings).toEqual([])
    expect(patchProjectProfile).not.toHaveBeenCalled()

    vi.mocked(findProjectIntake).mockResolvedValue(
      intake({ dismissed: [{ key: 'building_proposal', value: 'Haus B – Hofhaus' }] })
    )
    const again = await proposeIntakeBuilding(SESSION, PROJECT, JOB, {
      name: 'Haus B – Hofhaus',
      evidence: { fileName: 'Baubeschreibung.pdf', page: 1, quote: 'Haus B – Hofhaus' },
      values: [],
    })
    expect(again).toMatchObject({ outcome: 'refused', reason: 'dismissed', proposalId: null })
    expect(replaceIntakeProposals).toHaveBeenCalledTimes(1)
  })

  it('becomes a building on a yes, with the values the reading found for it as suggestions', async () => {
    useProfile({ ...emptyProfile(), facts: { 'building_type@bldg1': confirmedFact('building') } })
    vi.mocked(findProjectIntake).mockResolvedValue(intake({ status: 'ready', proposedBuildings: [proposed()] }))

    const answer = await decideProposal(SESSION, PROJECT, { action: 'confirm', proposalId: PROPOSAL_ID })

    expect(answer.buildingId).toBe('bldg2')
    expect(saved()).toMatchObject({ expected: [proposed()], next: [] })
    expect(op('/facts/building_name@bldg2')?.value).toMatchObject({ value: 'Haus B – Hofhaus', confidence: 'confirmed' })
    expect(op('/assumptions/storeys_above_ground@bldg2')?.value).toMatchObject({
      value: 3,
      source: 'agent_suggested',
      readingId: JOB,
      evidence: [{ kind: 'document', fileName: 'Baubeschreibung.pdf', page: 1, quote: '3 Obergeschoße' }],
    })
  })

  it('leaves out on a yes a value the person dismissed on the building it lands on', async () => {
    useProfile(emptyProfile())
    const dismissed = [{ key: 'storeys_above_ground@bldg1', value: 3 }]
    vi.mocked(findProjectIntake).mockResolvedValue(intake({ status: 'ready', proposedBuildings: [proposed()], dismissed }))
    vi.mocked(replaceIntakeProposals).mockImplementation(async (_org, _project, change) =>
      intake({ status: 'ready', proposedBuildings: [...change.next], dismissed })
    )

    const answer = await decideProposal(SESSION, PROJECT, { action: 'confirm', proposalId: PROPOSAL_ID })

    expect(answer.buildingId).toBe('bldg1')
    expect(op('/facts/building_name@bldg1')?.value).toMatchObject({ value: 'Haus B – Hofhaus' })
    expect(op('/assumptions/storeys_above_ground@bldg1')).toBeUndefined()
  })

  it('leaves out on a yes a value whose file is no longer readable', async () => {
    useProfile({ ...emptyProfile(), facts: { 'building_type@bldg1': confirmedFact('building') } })
    vi.mocked(findProjectIntake).mockResolvedValue(intake({ status: 'ready', proposedBuildings: [proposed()] }))
    vi.mocked(extractableDocuments).mockResolvedValue([document()])

    const answer = await decideProposal(SESSION, PROJECT, { action: 'confirm', proposalId: PROPOSAL_ID })

    expect(answer.buildingId).toBe('bldg2')
    expect(op('/facts/building_name@bldg2')?.value).toMatchObject({ value: 'Haus B – Hofhaus' })
    expect(op('/assumptions/storeys_above_ground@bldg2')).toBeUndefined()
  })

  it('puts the proposal back when the building cannot be written', async () => {
    vi.mocked(findProjectIntake)
      .mockResolvedValueOnce(intake({ status: 'ready', proposedBuildings: [proposed()] }))
      .mockResolvedValue(intake({ status: 'ready' }))
    vi.mocked(patchProjectProfile).mockRejectedValue(new ForbiddenError())

    await expect(decideProposal(SESSION, PROJECT, { action: 'confirm', proposalId: PROPOSAL_ID })).rejects.toBeInstanceOf(
      ForbiddenError
    )
    expect(saved(1).next).toEqual([proposed()])
  })

  it('answers 404 for a proposal the intake does not hold, writing nothing', async () => {
    await expect(decideProposal(SESSION, PROJECT, { action: 'confirm', proposalId: PROPOSAL_ID })).rejects.toBeInstanceOf(
      NotFoundError
    )
    expect(replaceIntakeProposals).not.toHaveBeenCalled()
    expect(patchProjectProfile).not.toHaveBeenCalled()
  })
})

describe('completeIntake', () => {
  beforeEach(() => {
    vi.mocked(completeProjectIntake).mockResolvedValue(
      intake({ status: 'completed', completedAt: new Date(NOW), completedBy: 'user_1' })
    )
  })

  it('closes a past project with its outcome and Abschluss, then finishes the review and settles the inbox', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(
      intake({ status: 'ready', mode: 'closing', closing: { outcome: 'completed', endedOn: '2024-06' } })
    )

    const view = await completeIntake(SESSION, PROJECT)

    expect(setProjectStatus).toHaveBeenCalledWith(
      SESSION,
      PROJECT,
      { status: 'closed', outcome: 'completed', endedOn: '2024-06' },
      undefined
    )
    expect(completeProjectIntake).toHaveBeenCalledWith(ORG, PROJECT, 'user_1', expect.any(Date))
    expect(onIntakeCompleted).toHaveBeenCalledWith({ organizationId: ORG, intakeId: 'intake-1' })
    expect(view.status).toBe('completed')
  })

  it('finishes an active project’s review with profile write and closes nothing', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(intake({ status: 'ready' }))

    await completeIntake(SESSION, PROJECT)

    expect(setProjectStatus).not.toHaveBeenCalled()
    expect(requireProjectAccess).toHaveBeenCalledWith(SESSION, PROJECT, ['project:memory:write', 'project:edit'])
  })

  it('confirms nothing by finishing: what was found stays as it was found', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(intake({ status: 'ready' }))
    await completeIntake(SESSION, PROJECT)
    expect(patchProjectProfile).not.toHaveBeenCalled()
  })

  it('answers a finished review as it is', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(intake({ status: 'completed', completedAt: new Date(NOW), completedBy: 'u' }))
    await completeIntake(SESSION, PROJECT)
    expect(completeProjectIntake).not.toHaveBeenCalled()
    expect(captureServer).not.toHaveBeenCalled()
  })

  it('sends project_setup_completed once, with counts and no text', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(intake({ status: 'ready' }))

    const view = await completeIntake(SESSION, PROJECT)

    expect(captureServer).toHaveBeenCalledTimes(1)
    expect(captureServer).toHaveBeenCalledWith({
      event: 'project_setup_completed',
      distinctId: 'user_1',
      organizationId: ORG,
      properties: {
        mode: 'active',
        documents_read: view.counts.documentsRead,
        suggested: view.counts.suggested,
        contradictions: view.counts.contradictions,
        decisive_open: view.counts.decisiveOpen,
        open_questions: view.openQuestions.length,
      },
    })
  })
})

describe('getIntakeView', () => {
  it('fails a reading the worker never reported back on, once it is older than 30 minutes', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(intake({ startedAt: new Date(Date.now() - 31 * 60 * 1000) }))
    vi.mocked(fetchBackendJobOutcome).mockResolvedValue(null)
    vi.mocked(endIntakeReading).mockResolvedValue(intake({ status: 'failed' }))

    const view = await getIntakeView(SESSION, PROJECT)

    expect(fetchBackendJobOutcome).toHaveBeenCalledWith(JOB, ORG)
    expect(endIntakeReading).toHaveBeenCalledWith(ORG, PROJECT, JOB, expect.objectContaining({ status: 'failed' }))
    expect(view.status).toBe('failed')
    expect(onIntakeReady).toHaveBeenCalledWith(expect.objectContaining({ recipientUserId: 'user_2', outcome: 'failed' }))
    expect(enqueueIntakeRead).not.toHaveBeenCalled()
  })

  it('queues the reading somebody asked for while the lost one still ran', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(intake({ startedAt: new Date(Date.now() - 31 * 60 * 1000), rerunRequested: true }))
    vi.mocked(fetchBackendJobOutcome).mockResolvedValue(null)
    vi.mocked(endIntakeReading).mockResolvedValue(intake({ status: 'failed', rerunRequested: true }))

    await getIntakeView(SESSION, PROJECT)

    expect(enqueueIntakeRead).toHaveBeenCalledExactlyOnceWith(ORG, PROJECT, 'user_2')
  })

  it('counts the documents the running reading has opened, live, against what it has before it', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(
      intake({ readingFiles: ['Einreichplan.pdf', 'Nicht lesbar.pdf'], documentsRead: [], startedAt: new Date() })
    )

    const view = await getIntakeView(SESSION, PROJECT)

    expect(view.readingProgress).toMatchObject({ documentsOpened: 1, documentsTotal: 2 })
  })

  it('leaves a young reading alone, and a running one', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(intake({ startedAt: new Date(Date.now() - 5 * 60 * 1000) }))
    await getIntakeView(SESSION, PROJECT)
    expect(fetchBackendJobOutcome).not.toHaveBeenCalled()

    vi.mocked(findProjectIntake).mockResolvedValue(intake({ startedAt: new Date(Date.now() - 31 * 60 * 1000) }))
    vi.mocked(fetchBackendJobOutcome).mockResolvedValue({ status: 'running', error: null, report: null, cards: null, message: null })
    expect((await getIntakeView(SESSION, PROJECT)).status).toBe('reading')
    expect(endIntakeReading).not.toHaveBeenCalled()
  })

  it('says what the reader may do, and counts what is unread', async () => {
    vi.mocked(requireProjectAccess).mockImplementation(async (_session, _project, permission) => {
      if (permission !== 'project:view') throw new ForbiddenError()
      return { role: 'project-viewer', closed: false, readsBecauseClosed: false }
    })

    const view = await getIntakeView(SESSION, PROJECT)

    expect(view).toMatchObject({ canDecide: false, canComplete: false, counts: { unreadDocuments: 2 } })
    expect(view.questions.map((question) => question.key)).toEqual(['storeys_above_ground@bldg1'])
  })

  it('hands on the first questions and counts the files nobody could read, until the setup is over', async () => {
    const starters = [{ kind: 'conditions' as const, documentName: 'Baubescheid.pdf' }]
    vi.mocked(getProjectStarters).mockResolvedValue(starters)
    const [first, ...rest] = await vi.mocked(extractableDocuments)('org', 'project', 'collection')
    vi.mocked(extractableDocuments).mockResolvedValue([{ ...first, status: 'failed' }, ...rest])

    vi.mocked(findProjectIntake).mockResolvedValue(intake({ status: 'ready' }))
    expect((await getIntakeView(SESSION, PROJECT)).start).toEqual({ starters, unreadableDocuments: 1 })

    vi.mocked(findProjectIntake).mockResolvedValue(intake({ status: 'ready', mode: 'closing', closing: { outcome: 'completed', endedOn: '2024-06' } }))
    expect((await getIntakeView(SESSION, PROJECT)).start).toBeUndefined()

    vi.mocked(findProjectIntake).mockResolvedValue(intake({ status: 'completed' }))
    expect((await getIntakeView(SESSION, PROJECT)).start).toBeUndefined()
  })

  it('is a 404 for a project set up without an intake', async () => {
    vi.mocked(findProjectIntake).mockResolvedValue(null)
    await expect(getIntakeView(SESSION, PROJECT)).rejects.toBeInstanceOf(NotFoundError)
  })
})

describe('saveSetupStep', () => {
  it('keeps the step on the project’s intake, for whoever reopens the setup, and shows it in the view', async () => {
    vi.mocked(setIntakeSetupStep).mockResolvedValue(intake({ setupStep: 'questions' }))

    expect(await saveSetupStep(SESSION, PROJECT, 'questions')).toEqual({ step: 'questions' })

    expect(requireProjectAccess).toHaveBeenCalledWith(SESSION, PROJECT, ['project:memory:write', 'project:edit'])
    expect(setIntakeSetupStep).toHaveBeenCalledWith(ORG, PROJECT, 'questions')

    vi.mocked(findProjectIntake).mockResolvedValue(intake({ setupStep: 'questions' }))
    expect((await getIntakeView(SESSION, PROJECT)).setupStep).toBe('questions')
  })

  it('lets a reader look without moving the step, and is a 404 without an intake', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValueOnce(new ForbiddenError())
    await expect(saveSetupStep(SESSION, PROJECT, 'profile')).rejects.toBeInstanceOf(ForbiddenError)
    expect(setIntakeSetupStep).not.toHaveBeenCalled()

    vi.mocked(setIntakeSetupStep).mockResolvedValue(null)
    await expect(saveSetupStep(SESSION, PROJECT, 'profile')).rejects.toBeInstanceOf(NotFoundError)
  })
})

describe('settleIntakeOutcome', () => {
  it('fails a reading whose job failed, and queues a rerun asked for meanwhile', async () => {
    vi.mocked(findProjectIntakeByJobId).mockResolvedValue(intake())
    vi.mocked(endIntakeReading).mockResolvedValue(intake({ status: 'failed', rerunRequested: true }))

    const settled = await settleIntakeOutcome(ORG, JOB, 'failure')

    expect(endIntakeReading).toHaveBeenCalledWith(ORG, PROJECT, JOB, expect.objectContaining({ status: 'failed' }))
    expect(enqueueIntakeRead).toHaveBeenCalledWith(ORG, PROJECT, 'user_2')
    expect(settled?.status).toBe('failed')
  })

  it('tells the requester a failed reading failed: they were told they could leave', async () => {
    vi.mocked(findProjectIntakeByJobId).mockResolvedValue(intake())
    vi.mocked(endIntakeReading).mockResolvedValue(intake({ status: 'failed' }))

    await settleIntakeOutcome(ORG, JOB, 'failure')

    expect(onIntakeReady).toHaveBeenCalledWith(
      expect.objectContaining({ recipientUserId: 'user_2', outcome: 'failed', projectName: 'Wohnbau Seestraße', decisiveOpen: 0 })
    )
  })

  it('tells the requester a reading that succeeded without its finish is ready, with its decisive questions', async () => {
    vi.mocked(findProjectIntakeByJobId).mockResolvedValue(intake())
    vi.mocked(endIntakeReading).mockResolvedValue(intake({ status: 'ready' }))

    await settleIntakeOutcome(ORG, JOB, 'success')

    expect(onIntakeReady).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'ready', decisiveOpen: 1, summary: null }))
  })

  it('tells nobody when the reading had no requester, and never fails the ending over the notice', async () => {
    vi.mocked(findProjectIntakeByJobId).mockResolvedValue(intake())
    vi.mocked(endIntakeReading).mockResolvedValue(intake({ status: 'failed', requestedBy: null }))
    await settleIntakeOutcome(ORG, JOB, 'failure')
    expect(onIntakeReady).not.toHaveBeenCalled()

    vi.mocked(endIntakeReading).mockResolvedValue(intake({ status: 'failed' }))
    vi.mocked(findProjectInOrg).mockRejectedValueOnce(new Error('db down'))
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect((await settleIntakeOutcome(ORG, JOB, 'failure'))?.status).toBe('failed')
  })

  it('leaves a reading that already finished, and knows no other job', async () => {
    vi.mocked(findProjectIntakeByJobId).mockResolvedValue(intake({ status: 'ready' }))
    expect((await settleIntakeOutcome(ORG, JOB, 'interrupted'))?.status).toBe('ready')
    expect(endIntakeReading).not.toHaveBeenCalled()

    vi.mocked(findProjectIntakeByJobId).mockResolvedValue(null)
    expect(await settleIntakeOutcome(ORG, 'other', 'failure')).toBeNull()
  })
})
