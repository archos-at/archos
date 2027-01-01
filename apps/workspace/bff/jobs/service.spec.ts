/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/base-knowledge/context/service', () => ({ knowledgeContextForTurn: vi.fn(async () => undefined) }))
vi.mock('@/lib/authz/projects', () => ({
  requireProjectAccess: vi.fn().mockResolvedValue({ role: 'project-admin' }),
}))

vi.mock('@/lib/authz/feature-flags', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/authz/feature-flags')>()),
  requireAutomationEnabled: vi.fn().mockReturnValue(null),
}))

vi.mock('@/lib/tasks/subject-access', () => ({
  requireMaySeeSubject: vi.fn(async () => undefined),
  withoutUnreadableSubjects: vi.fn(async (_session: unknown, _projectId: string, rows: unknown[]) => rows),
}))

const runOwner = vi.hoisted(() => ({ ownerGone: vi.fn(async (): Promise<string | null> => null), ownersGone: vi.fn(async (): Promise<Set<string>> => new Set()) }))
vi.mock('@/lib/tasks/run-owner', () => runOwner)

vi.mock('@/lib/conversations/repository', () => ({
  insertConversation: vi.fn(),
  insertMessages: vi.fn(),
  deleteConversationInOrg: vi.fn(),
  findMessageInConversation: vi.fn(),
}))

vi.mock('@/lib/runs/service', () => ({
  createRunMessage: vi.fn(async (_conversationId: string, runId: string) => ({ id: `msg-${runId}` })),
}))

vi.mock('@/lib/organizations/time-zone', () => ({ officeTimeZone: vi.fn(async () => 'Europe/London') }))
vi.mock('@/lib/projects/repository', () => ({
  findProjectInOrg: vi.fn(),
}))

vi.mock('@/lib/budgets/service', () => ({
  getBudgetStatus: vi.fn(),
}))

vi.mock('@/lib/model-config/service', () => ({
  getEffectiveModelOverrides: vi.fn(),
}))

vi.mock('@/lib/project-profile/prompt-view-load', () => ({
  loadProjectPromptView: vi.fn(),
}))
vi.mock('@/lib/project-profile/prompt-view', () => ({
  loadProjectFederalState: vi.fn(),
}))

vi.mock('@/lib/conversation-context', () => ({
  resolveConversationContext: vi.fn(),
}))
vi.mock('@/lib/conversation-context/resolve', async () => {
  const { resolveConversationContext } = await import('@/lib/conversation-context')
  return {
    resolveRunConversationContext: vi.fn(async (session: unknown, request: { projectId: string; conversationId?: string | null; kind: 'run' }) => {
      const conversationId = request.conversationId === 's_elsewhere' ? undefined : (request.conversationId ?? undefined)
      const context = await resolveConversationContext(session as never, { projectId: request.projectId, conversationId, kind: request.kind })
      return { ...context, conversationId: conversationId ?? null }
    }),
  }
})
vi.mock('@/lib/auth/pinned-session', () => ({
  resolvePinnedRequesterSessionStrict: vi.fn(async (who: { userId: string; organizationId: string }) => ({ ...who })),
}))

vi.mock('@/lib/request-context', async (importActual) => ({
  ...(await importActual<typeof import('@/lib/request-context')>()),
  buildRequestContextWireHeaders: vi.fn(() => ({})),
  encodeBudgetHeader: vi.fn(() => 'budget-header'),
}))
vi.mock('@/lib/auth/person', () => ({
  resolvePerson: vi.fn(async () => ({ name: null, email: null, organizationName: null })),
}))

vi.mock('@/lib/workos/feature-flags', () => ({
  isOrgFeatureEnabled: vi.fn(),
  isOrgFeatureEnabledStrict: vi.fn(async () => true),
  isMemoryReflectionEnabled: vi.fn(async () => true),
}))

vi.mock('@/lib/projects/memory-service', () => ({
  buildProjectMemoryDigest: vi.fn(async () => null),
}))

vi.mock('@/lib/skills/service', () => ({
  resolveSkillSnapshot: vi.fn(),
  resolveSelectableSkills: vi.fn(),
}))

vi.mock('@/lib/tasks/service', () => ({
  announceScheduledRunNotStarted: vi.fn(async () => undefined),
  previousDecisionsBlock: vi.fn(async () => ''),
  previousResultBlock: vi.fn(async () => ''),
  decodeCursorParam: vi.fn(() => null),
  toTaskRunViews: vi.fn(async (_session: unknown, _projectId: string, runs: readonly TaskRun[]) =>
    runs.map((run) => ({ id: run.id, status: run.status, trigger: run.trigger })),
  ),
}))

const resolveInboxItemsOfMatter = vi.hoisted(() => vi.fn(async () => 0))
vi.mock('@/lib/inbox/service', () => ({ resolveInboxItemsOfMatter }))

vi.mock('@/lib/tasks/repository', () => ({
  insertDefinition: vi.fn(),
  listDefinitionPage: vi.fn(),
  listLastRuns: vi.fn(async () => []),
  findDefinition: vi.fn(),
  updateDefinition: vi.fn(),
  deleteDefinition: vi.fn(),
  insertRun: vi.fn(),
  findRunByBackendJobId: vi.fn(),
  ranWhenDelegated: vi.fn(),
  hasRunInProgress: vi.fn(async () => false),
}))

vi.mock('@/lib/tasks/basis-access', () => ({
  readableBasis: vi.fn(async () => new Map()),
  withKeptHidden: vi.fn(async (_reader: unknown, edited: unknown) => edited),
  sessionBasisReader: vi.fn((_session: unknown, projectId: string) => ({ projectId })),
  runBasisReader: vi.fn((_organizationId: string, userId: string, projectId: string) => ({ userId, projectId })),
}))

const captureServer = vi.hoisted(() => vi.fn(() => true))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer }))

vi.mock('./backend-client', async (importActual) => {
  const actual = await importActual<typeof import('./backend-client')>()
  return { ...actual, submitJob: vi.fn() }
})

import { getTenantContext, withTenant } from '@/lib/db/tenant-context'
import { requireProjectAccess } from '@/lib/authz/projects'
import { requireAutomationEnabled } from '@/lib/authz/feature-flags'
import { isOrgFeatureEnabled } from '@/lib/workos/feature-flags'
import { findProjectInOrg } from '@/lib/projects/repository'
import { resolveConversationContext } from '@/lib/conversation-context'
import { closedContext } from '@/lib/conversation-context/context.fixtures'
import { getEffectiveModelOverrides } from '@/lib/model-config/service'
import { loadProjectFederalState } from '@/lib/project-profile/prompt-view'
import { loadProjectPromptView } from '@/lib/project-profile/prompt-view-load'
import { resolveSkillSnapshot } from '@/lib/skills/service'
import { deleteConversationInOrg, insertConversation, insertMessages } from '@/lib/conversations/repository'
import { createRunMessage } from '@/lib/runs/service'
import { runChatId } from '@/lib/tasks/task-thread'
import { previousDecisionsBlock, previousResultBlock } from '@/lib/tasks/service'
import * as repository from '@/lib/tasks/repository'
import { readableBasis, withKeptHidden } from '@/lib/tasks/basis-access'
import { requireMaySeeSubject, withoutUnreadableSubjects } from '@/lib/tasks/subject-access'
import { submitJob, JobSubmitError, JobSubmitSkippedError } from './backend-client'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { TaskDefinition, TaskRun } from '@/lib/db/schema/task-model'
import type { SkillSnapshot } from '@/lib/skills/types'
import {
  createJob,
  deleteJob,
  fireJob,
  fireScheduledJob,
  listJobs,
  runJobNow,
  updateJob,
} from './service'
import { RunPostponedError } from './scheduled-start'
import { submitAgentRun } from './submit-agent-run'
import { AGENT_RUN_INPUT_MAX_CHARS } from './types'
import { RUN_REFUSED_BECAUSE } from '@/lib/tasks/run-refusals'
import { getBudgetStatus } from '@/lib/budgets/service'
import { buildRequestContextWireHeaders } from '@/lib/request-context'

const emptySkill = {} as SkillSnapshot
const skillSnapshot: SkillSnapshot = {
  name: 'submission-check',
  description: 'Was fehlt',
  body: '# Einreichcheck',
  metadata: {},
  origin: 'platform',
}

const session = {
  userId: 'user_1',
  email: 'p@example.test',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'member',
  permissions: [],
  featureFlags: null,
  accessToken: '',
  name: null,
} as AuthorizedSession

const PROJECT = '11111111-1111-4111-8111-111111111111'
const DEFINITION = '22222222-2222-4222-8222-222222222222'

function definitionRow(overrides: Partial<TaskDefinition> = {}): TaskDefinition {
  return {
    id: DEFINITION,
    organizationId: 'org_1',
    projectId: PROJECT,
    kind: 'chat',
    title: 'Wochencheck',
    plan: { prompt: 'Prüf das', skill: emptySkill, dataSources: ['knowledge_layer'] },
    requesterUserId: 'user_1',
    requesterEmail: 'p@example.test',
    trigger: 'manual',
    enabled: true,
    scheduleCron: null,
    scheduleTimezone: 'UTC',
    nextRunAt: null,
    dueAt: null,
    budgetUsd: null,
    lastRunAt: null,
    createdAt: new Date('2026-09-01T00:00:00Z'),
    updatedAt: new Date('2026-09-01T00:00:00Z'),
    ...overrides,
  } as TaskDefinition
}

function runRow(overrides: Partial<TaskRun> = {}): TaskRun {
  return {
    id: 'run-1',
    organizationId: 'org_1',
    projectId: PROJECT,
    definitionId: DEFINITION,
    kind: 'chat',
    title: 'Wochencheck',
    plan: { prompt: 'Prüf das', skill: emptySkill, dataSources: ['knowledge_layer'] },
    requesterUserId: 'user_1',
    requesterEmail: 'p@example.test',
    trigger: 'schedule',
    triggeredBy: 'scheduler',
    status: 'running',
    error: null,
    skillSnapshot: emptySkill,
    backendJobId: 'backend-1',
    conversationId: 's_conv_1',
    filedDocumentId: null,
    filingStatus: null,
    filingDetail: null,
    review: null,
    reviewReason: null,
    reviewedBy: null,
    reviewedAt: null,
    createdAt: new Date('2026-09-14T06:00:00Z'),
    startedAt: new Date('2026-09-14T06:00:00Z'),
    finishedAt: null,
    updatedAt: new Date('2026-09-14T06:00:00Z'),
    ...overrides,
  } as TaskRun
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-admin' } as never)
  vi.mocked(requireAutomationEnabled).mockReturnValue(null)
  vi.mocked(isOrgFeatureEnabled).mockResolvedValue(true)
  vi.mocked(findProjectInOrg).mockResolvedValue({ collectionName: 'proj_x', status: 'active' } as never)
  vi.mocked(resolveConversationContext).mockImplementation(async (_session, request) => {
    const closed = closedContext(request.kind, request.conversationId ?? null)
    return { ...closed, may: { ...closed.may, shelves: [{ collection: 'base_corpus', shelf: 'base' }, { collection: 'proj_x', shelf: 'project' }] } }
  })
  vi.mocked(getEffectiveModelOverrides).mockResolvedValue(null)
  vi.mocked(loadProjectPromptView).mockResolvedValue(null)
  vi.mocked(loadProjectFederalState).mockResolvedValue(null)
  vi.mocked(insertConversation).mockResolvedValue({ id: 's_conv_1' } as never)
  vi.mocked(repository.insertDefinition).mockImplementation(async (values) => ({ ...definitionRow(), ...values }) as TaskDefinition)
  vi.mocked(repository.updateDefinition).mockImplementation(async (_id, _org, patch) => ({ ...definitionRow(), ...patch }) as TaskDefinition)
  vi.mocked(repository.insertRun).mockImplementation(async (values) => ({ ...runRow(), ...values }) as TaskRun)
  vi.mocked(submitJob).mockResolvedValue({ jobId: 'backend-1' } as never)
  vi.mocked(previousDecisionsBlock).mockResolvedValue('')
  vi.mocked(previousResultBlock).mockResolvedValue('')
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

describe('createJob', () => {
  it('needs only project:edit to create a manual definition', async () => {
    await createJob(session, PROJECT, { name: 'Wochencheck', prompt: 'Prüf das' })

    expect(requireProjectAccess).toHaveBeenCalledTimes(1)
    expect(requireProjectAccess).toHaveBeenCalledWith(session, PROJECT, 'project:edit')
    expect(repository.insertDefinition).toHaveBeenCalledWith(
      expect.objectContaining({ trigger: 'manual', enabled: true, scheduleCron: null, nextRunAt: null })
    )
  })

  it('refuses a basis file not every member may read: the run cannot read it and everyone sees its result', async () => {
    const file = { documentId: 'doc-fees', name: 'Honorar.pdf' }
    const readable = { ...file, scope: 'project', projectId: PROJECT, folderId: 'folder-fees', current: null } as const
    vi.mocked(readableBasis).mockResolvedValueOnce(new Map([[file.documentId, readable]])).mockResolvedValueOnce(new Map())

    await expect(
      createJob(session, PROJECT, { name: 'Honorar', prompt: 'Prüf das', grounding: { documents: [file], guidelines: [] } }, 'en'),
    ).rejects.toMatchObject({ status: 403, details: { action: 'taskBasis' }, message: expect.stringContaining('Remove the file') })
    expect(repository.insertDefinition).not.toHaveBeenCalled()
  })

  it('creates nothing for the whole office when the person may not manage templates', async () => {
    const brief = { output: { format: 'answer' as const, structure: [] }, rules: [], criteria: [], missing: [], folder: null, scope: 'office' as const }
    vi.mocked(requireProjectAccess).mockImplementation(async (_session, _project, permission) => {
      if (permission === 'project:skills:manage') throw new Error('forbidden')
      return { role: 'project-editor' } as never
    })
    await expect(createJob(session, PROJECT, { name: 'Für alle', prompt: 'Sammle.', brief } as never)).rejects.toThrow('forbidden')
    expect(repository.insertDefinition).not.toHaveBeenCalled()
    vi.mocked(repository.findDefinition).mockResolvedValue(definitionRow())
    await expect(updateJob(session, PROJECT, 'job-1', { brief } as never)).rejects.toThrow('forbidden')
    expect(repository.updateDefinition).not.toHaveBeenCalled()
  })

  it('needs project:skills:manage as well to give it a recurring trigger', async () => {
    await createJob(session, PROJECT, {
      name: 'Wochencheck',
      prompt: 'Prüf das',
      scheduleCron: '0 8 * * 1',
      scheduleTimezone: 'Europe/Vienna',
    })

    expect(requireProjectAccess).toHaveBeenCalledWith(session, PROJECT, 'project:edit')
    expect(requireProjectAccess).toHaveBeenCalledWith(session, PROJECT, 'project:skills:manage')
    const insert = vi.mocked(repository.insertDefinition).mock.calls[0][0]
    expect(insert.trigger).toBe('schedule')
    expect(insert.scheduleCron).toBe('0 8 * * 1')
    expect(insert.nextRunAt).toBeInstanceOf(Date)
  })

  it('puts a schedule that names no zone in the office’s, on a new task and on one that had none', async () => {
    await createJob(session, PROJECT, { name: 'Wochencheck', prompt: 'Prüf das', scheduleCron: '0 8 * * 1' })
    expect(repository.insertDefinition).toHaveBeenCalledWith(expect.objectContaining({ scheduleTimezone: 'Europe/London' }))

    vi.mocked(repository.findDefinition).mockResolvedValue(definitionRow({ scheduleTimezone: 'UTC' }))
    await updateJob(session, PROJECT, DEFINITION, { scheduleCron: '0 8 * * 1' })
    expect(repository.updateDefinition).toHaveBeenLastCalledWith(DEFINITION, 'org_1', expect.objectContaining({ scheduleTimezone: 'Europe/London' }))

    vi.mocked(repository.findDefinition).mockResolvedValue(definitionRow({ scheduleTimezone: 'Asia/Tokyo', scheduleCron: '0 6 * * 1', trigger: 'schedule' }))
    await updateJob(session, PROJECT, DEFINITION, { scheduleCron: '0 8 * * 1' })
    expect(repository.updateDefinition).toHaveBeenLastCalledWith(DEFINITION, 'org_1', expect.objectContaining({ scheduleTimezone: 'Asia/Tokyo' }))
  })

  it('makes a one-shot out of a due date, and asks for no extra permission', async () => {
    const dueAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)

    await createJob(session, PROJECT, {
      name: 'Vor der Abgabe',
      prompt: 'Prüf die Einreichplanung.',
      dueAt,
    })

    expect(requireProjectAccess).toHaveBeenCalledTimes(1)
    expect(requireProjectAccess).toHaveBeenCalledWith(session, PROJECT, 'project:edit')

    const insert = vi.mocked(repository.insertDefinition).mock.calls[0][0]
    expect(insert.trigger).toBe('once')
    expect(insert.scheduleCron).toBeNull()
    expect(insert.dueAt).toEqual(dueAt)
    expect(insert.nextRunAt).toEqual(dueAt)
  })

  it('refuses a due date in the past rather than scheduling a run that already missed', async () => {
    await expect(
      createJob(session, PROJECT, {
        name: 'Zu spät',
        prompt: 'Prüf das',
        dueAt: new Date(Date.now() - 60_000),
      })
    ).rejects.toThrow(/future/i)
    expect(repository.insertDefinition).not.toHaveBeenCalled()
  })

  it('leaves a paused one-shot out of the due scan', async () => {
    const dueAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)

    await createJob(session, PROJECT, {
      name: 'Vorbereitet, noch nicht scharf',
      prompt: 'Prüf das',
      dueAt,
      enabled: false,
    })

    const insert = vi.mocked(repository.insertDefinition).mock.calls[0][0]
    expect(insert.dueAt).toEqual(dueAt)
    expect(insert.nextRunAt).toBeNull()
  })

  it('pins the attached skill and always-on knowledge into the frozen plan', async () => {
    vi.mocked(resolveSkillSnapshot).mockResolvedValue(skillSnapshot)

    await createJob(session, PROJECT, {
      name: 'Wochencheck',
      prompt: 'Prüf das',
      skillName: 'submission-check',
      dataSources: ['web'],
    })

    const insert = vi.mocked(repository.insertDefinition).mock.calls[0][0]
    expect(resolveSkillSnapshot).toHaveBeenCalledWith('submission-check', 'org_1', {
      userId: 'user_1',
      projectId: '11111111-1111-4111-8111-111111111111',
    })
    expect(insert.plan.skill).toEqual(skillSnapshot)
    expect(insert.plan.dataSources).toEqual(['knowledge_layer', 'ris', 'web'])
  })
})

describe('a task about a document the person may no longer read', () => {
  const hidden = () => vi.mocked(requireMaySeeSubject).mockRejectedValueOnce(new NotFoundError('Task not found.'))

  it.each([
    ['changed', () => updateJob(session, PROJECT, DEFINITION, {})],
    ['deleted', () => deleteJob(session, PROJECT, DEFINITION)],
    ['started', () => runJobNow(session, PROJECT, DEFINITION)],
  ])('is not %s', async (_what, act) => {
    vi.mocked(repository.findDefinition).mockResolvedValue(definitionRow())
    hidden()

    await expect(act()).rejects.toBeInstanceOf(NotFoundError)

    expect(repository.updateDefinition).not.toHaveBeenCalled()
    expect(repository.deleteDefinition).not.toHaveBeenCalled()
    expect(repository.insertRun).not.toHaveBeenCalled()
  })

  it('is not listed', async () => {
    vi.mocked(repository.listDefinitionPage).mockResolvedValue({ rows: [definitionRow()], next: null })
    vi.mocked(withoutUnreadableSubjects).mockResolvedValueOnce([])

    await expect(listJobs(session, PROJECT, { limit: 10 })).resolves.toMatchObject({ tasks: [] })
  })
})

describe('updateJob', () => {
  it('does not ask for the recurring permission when the result stays a one-off', async () => {
    vi.mocked(repository.findDefinition).mockResolvedValue(definitionRow())

    await updateJob(session, PROJECT, DEFINITION, { prompt: 'Prüf das nochmal' })

    expect(requireProjectAccess).toHaveBeenCalledTimes(1)
    expect(requireProjectAccess).toHaveBeenCalledWith(session, PROJECT, 'project:edit')
  })

  it('asks for it when a patch turns the definition into a recurring one', async () => {
    vi.mocked(repository.findDefinition).mockResolvedValue(definitionRow())

    await updateJob(session, PROJECT, DEFINITION, { scheduleCron: '0 8 * * 1' })

    expect(requireProjectAccess).toHaveBeenCalledWith(session, PROJECT, 'project:skills:manage')
    expect(vi.mocked(repository.updateDefinition).mock.calls[0][2]).toMatchObject({
      trigger: 'schedule',
      scheduleCron: '0 8 * * 1',
    })
  })

  it('refuses a due time for a recurring task rather than answering it as saved', async () => {
    vi.mocked(repository.findDefinition).mockResolvedValue(definitionRow({ trigger: 'schedule', scheduleCron: '0 8 * * 1' }))

    await expect(updateJob(session, PROJECT, DEFINITION, { dueAt: new Date(Date.now() + 86_400_000) })).rejects.toThrow(
      'not both'
    )
    expect(repository.updateDefinition).not.toHaveBeenCalled()
  })

  it('keeps a one-shot due date through an unrelated patch', async () => {
    const dueAt = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000)
    vi.mocked(repository.findDefinition).mockResolvedValue(
      definitionRow({ trigger: 'once', dueAt, nextRunAt: dueAt })
    )

    await updateJob(session, PROJECT, DEFINITION, { prompt: 'Prüf das nochmal' })

    expect(vi.mocked(repository.updateDefinition).mock.calls[0][2]).toMatchObject({
      trigger: 'once',
      dueAt,
    })
  })

  it('clears the due date when a patch pins a cron instead', async () => {
    vi.mocked(repository.findDefinition).mockResolvedValue(
      definitionRow({ trigger: 'once', dueAt: new Date(Date.now() + 86_400_000) })
    )

    await updateJob(session, PROJECT, DEFINITION, { scheduleCron: '0 8 * * 1' })

    const patch = vi.mocked(repository.updateDefinition).mock.calls[0][2]
    expect(patch.trigger).toBe('schedule')
    expect(patch.dueAt).toBeNull()
  })

  it('turns a one-shot back into a manual task on an explicit null', async () => {
    vi.mocked(repository.findDefinition).mockResolvedValue(
      definitionRow({ trigger: 'once', dueAt: new Date(Date.now() + 86_400_000) })
    )

    await updateJob(session, PROJECT, DEFINITION, { dueAt: null })

    expect(vi.mocked(repository.updateDefinition).mock.calls[0][2]).toMatchObject({
      trigger: 'manual',
      dueAt: null,
      nextRunAt: null,
    })
  })

  it('detaches a skill on an explicit null without re-resolving a name', async () => {
    vi.mocked(repository.findDefinition).mockResolvedValue(
      definitionRow({ plan: { prompt: 'x', skill: skillSnapshot, dataSources: null } })
    )

    await updateJob(session, PROJECT, DEFINITION, { skillName: null })

    expect(resolveSkillSnapshot).not.toHaveBeenCalled()
    expect(vi.mocked(repository.updateDefinition).mock.calls[0][2].plan?.skill).toEqual(emptySkill)
  })

  it('is a 404 for a definition outside the project', async () => {
    vi.mocked(repository.findDefinition).mockResolvedValue(null)
    await expect(updateJob(session, PROJECT, DEFINITION, { prompt: 'x' })).rejects.toBeInstanceOf(NotFoundError)
  })

  it('pins a task on `pinned: true` once, needing project:skills:manage, and keeps the first pin', async () => {
    const first = new Date('2026-12-01T08:00:00Z')
    vi.mocked(repository.findDefinition).mockResolvedValue(definitionRow())

    await updateJob(session, PROJECT, DEFINITION, { pinned: true })

    expect(requireProjectAccess).toHaveBeenCalledWith(session, PROJECT, 'project:skills:manage')
    expect(vi.mocked(repository.updateDefinition).mock.calls[0][2].pinnedAt).toBeInstanceOf(Date)
    expect(captureServer).toHaveBeenCalledWith(expect.objectContaining({ event: 'task_pinned' }))

    vi.mocked(repository.findDefinition).mockResolvedValue(definitionRow({ pinnedAt: first }))
    captureServer.mockClear()
    await updateJob(session, PROJECT, DEFINITION, { pinned: true })
    expect(vi.mocked(repository.updateDefinition).mock.calls[1][2].pinnedAt).toBe(first)
    expect(captureServer).not.toHaveBeenCalledWith(expect.objectContaining({ event: 'task_pinned' }))
  })

  describe('a change that leaves the time alone', () => {
    const DAY_MS = 86_400_000
    const oneOff = (due: Date, overrides: Partial<TaskDefinition> = {}) =>
      vi.mocked(repository.findDefinition).mockResolvedValue(definitionRow({ trigger: 'once', dueAt: due, ...overrides }))
    const written = () => vi.mocked(repository.updateDefinition).mock.calls[0][2]

    it.each([{ pinned: true }, { name: 'Neuer Name' }, { prompt: 'Neu' }, { enabled: false }, { enabled: true }])(
      'takes %j on a one-off whose date has passed, and arms nothing',
      async (patch) => {
        const dueAt = new Date(Date.now() - DAY_MS)
        oneOff(dueAt)

        await updateJob(session, PROJECT, DEFINITION, patch)

        expect(written()).toMatchObject({ trigger: 'once', dueAt, nextRunAt: null })
      },
    )

    it.each([{ pinned: true }, { name: 'Neuer Name' }, { enabled: false }])(
      'never arms a delegated task that ran at once, on %j',
      async (patch) => {
        oneOff(new Date(Date.now() + DAY_MS))

        await updateJob(session, PROJECT, DEFINITION, patch)

        expect(written().nextRunAt).toBeNull()
      },
    )

    it('resumes a paused one-off for its date, but not a delegated one that already ran', async () => {
      const dueAt = new Date(Date.now() + DAY_MS)
      oneOff(dueAt, { enabled: false })
      vi.mocked(repository.ranWhenDelegated).mockResolvedValueOnce(false).mockResolvedValueOnce(true)

      await updateJob(session, PROJECT, DEFINITION, { enabled: true })
      await updateJob(session, PROJECT, DEFINITION, { enabled: true })

      const next = vi.mocked(repository.updateDefinition).mock.calls.map(([, , patch]) => patch.nextRunAt)
      expect(next).toEqual([dueAt, null])
      expect(repository.ranWhenDelegated).toHaveBeenCalledWith(DEFINITION, 'org_1')
    })

    it('reads the date the editor sends back to the minute as the same date', async () => {
      const dueAt = new Date('2026-09-18T21:59:59.999Z')
      oneOff(dueAt)

      await updateJob(session, PROJECT, DEFINITION, { name: 'Neu', scheduleCron: null, dueAt: new Date('2026-09-18T21:59:00Z') })

      expect(written()).toMatchObject({ dueAt, nextRunAt: null })
    })

    it('still refuses a new date in the past, and arms a new one in the future', async () => {
      oneOff(new Date(Date.now() - DAY_MS))
      await expect(updateJob(session, PROJECT, DEFINITION, { dueAt: new Date(Date.now() - 2 * DAY_MS) })).rejects.toThrow(/future/i)

      const dueAt = new Date(Date.now() + DAY_MS)
      await updateJob(session, PROJECT, DEFINITION, { dueAt })
      expect(written()).toMatchObject({ dueAt, nextRunAt: dueAt })
    })

    it('keeps the next turn of a schedule through a rename, and finds one again on resume', async () => {
      const nextRunAt = new Date(Date.now() + DAY_MS)
      const recurring = { trigger: 'schedule' as const, scheduleCron: '0 8 * * 1' }
      vi.mocked(repository.findDefinition).mockResolvedValue(definitionRow({ ...recurring, nextRunAt }))
      await updateJob(session, PROJECT, DEFINITION, { name: 'Neu' })
      expect(written().nextRunAt).toBe(nextRunAt)

      vi.mocked(repository.findDefinition).mockResolvedValue(definitionRow({ ...recurring, enabled: false }))
      await updateJob(session, PROJECT, DEFINITION, { enabled: true })
      expect(vi.mocked(repository.updateDefinition).mock.calls[1][2].nextRunAt).toBeInstanceOf(Date)
    })
  })

  it('keeps a file of the basis the editor may not open, and tells them only that it is there', async () => {
    const hidden = { documents: [{ documentId: 'doc-fees', name: 'Honorar.pdf' }], guidelines: [] }
    const existing = definitionRow()
    vi.mocked(repository.findDefinition).mockResolvedValue({ ...existing, plan: { ...existing.plan, grounding: hidden } })
    vi.mocked(withKeptHidden).mockResolvedValueOnce(hidden)

    const view = await updateJob(session, PROJECT, DEFINITION, { grounding: null })

    expect(withKeptHidden).toHaveBeenCalledWith({ projectId: PROJECT }, null, hidden)
    expect(vi.mocked(repository.updateDefinition).mock.calls[0][2].plan?.grounding).toEqual(hidden)
    expect(view.grounding).toEqual({ documents: [], guidelines: [], hiddenDocuments: 1 })
  })

  it('runs on the files every member may read, whoever starts it', async () => {
    const existing = definitionRow({ requesterUserId: 'user_owner' })
    const grounding = { documents: [{ documentId: 'doc-fees', name: 'Honorar.pdf' }], guidelines: [] }
    await fireJob({ ...existing, plan: { ...existing.plan, grounding } }, 'manual', 'user_1')

    expect(readableBasis).toHaveBeenCalledWith({ userId: 'user_owner', projectId: PROJECT }, [grounding])
    expect(vi.mocked(submitJob).mock.calls[0][0].input).not.toContain('Honorar.pdf')
  })

  it('unpins on `pinned: false` and leaves the pin alone on a patch without it', async () => {
    vi.mocked(repository.findDefinition).mockResolvedValue(definitionRow({ pinnedAt: new Date() }))

    await updateJob(session, PROJECT, DEFINITION, { pinned: false })
    await updateJob(session, PROJECT, DEFINITION, { prompt: 'Prüf das nochmal' })

    expect(vi.mocked(repository.updateDefinition).mock.calls[0][2].pinnedAt).toBeNull()
    expect(vi.mocked(repository.updateDefinition).mock.calls[1][2]).not.toHaveProperty('pinnedAt')
  })
})

describe('deleteJob', () => {
  it('leaves the tight gate where the recurring risk sits', async () => {
    vi.mocked(repository.findDefinition).mockResolvedValue(
      definitionRow({ trigger: 'schedule', scheduleCron: '0 8 * * 1' })
    )
    vi.mocked(repository.deleteDefinition).mockResolvedValue(true)

    await deleteJob(session, PROJECT, DEFINITION)

    expect(requireProjectAccess).toHaveBeenCalledWith(session, PROJECT, 'project:skills:manage')
  })

  it('settles what anybody was told about its failures', async () => {
    vi.mocked(repository.findDefinition).mockResolvedValue(definitionRow())
    await deleteJob(session, PROJECT, DEFINITION)
    expect(resolveInboxItemsOfMatter).toHaveBeenCalledWith({ organizationId: 'org_1', types: ['task_run.failed'], matterKey: `task:${DEFINITION}` })
  })
})

describe('listJobs', () => {
  it('answers one page of task views and the cursor of the next', async () => {
    const dueAt = new Date('2026-10-02T07:00:00.000Z')
    vi.mocked(repository.listDefinitionPage).mockResolvedValue({
      rows: [definitionRow({ id: 'one-shot-1', trigger: 'once', dueAt, nextRunAt: dueAt })],
      next: { createdAt: '2026-10-01T07:00:00.123456', id: '33333333-3333-4333-8333-333333333333' },
    })

    const page = await listJobs(session, PROJECT, { limit: 1 })

    expect(page.tasks).toEqual([expect.objectContaining({ id: 'one-shot-1', dueAt: dueAt.toISOString() })])
    expect(page.tasks[0]).not.toHaveProperty('skillSnapshot')
    expect(page.nextCursor).toEqual(expect.any(String))
    expect(repository.listDefinitionPage).toHaveBeenCalledWith(PROJECT, 'org_1', { limit: 1, cursor: null })
  })

  it('says of each how its last run went, and which run last had a basis when that one had none', async () => {
    const ran = { lastRunAt: new Date('2026-10-01T07:00:00.000Z') }
    const grounding = { documents: [], guidelines: [] }
    const plan = { ...definitionRow().plan, grounding }
    vi.mocked(repository.listDefinitionPage).mockResolvedValue({
      rows: [definitionRow({ id: 'skipped', plan, ...ran }), definitionRow({ id: 'read', plan, ...ran }), definitionRow({ id: 'new', plan })],
      next: null,
    })
    const runOf = (definitionId: string, id: string, groundingSnapshot?: object) =>
      ({ id, definitionId, status: groundingSnapshot ? 'succeeded' : 'skipped', plan: { groundingSnapshot } }) as unknown as TaskRun
    vi.mocked(repository.listLastRuns).mockImplementation(async (_organizationId, ids, { grounded } = {}) =>
      grounded ? ids.map((id) => runOf(id, `${id}-grounded`, grounding)) : [runOf('skipped', 'skipped-last'), runOf('read', 'read-last', grounding)],
    )

    const { tasks } = await listJobs(session, PROJECT, { limit: 3 })

    expect(tasks.map((task) => [task.id, task.lastRun?.id, task.lastGroundedRun?.id])).toEqual([
      ['skipped', 'skipped-last', 'skipped-grounded'],
      ['read', 'read-last', undefined],
      ['new', undefined, undefined],
    ])
    expect(vi.mocked(repository.listLastRuns).mock.calls.map(([, ids]) => ids)).toEqual([['skipped', 'read', 'new'], ['skipped']])
    vi.mocked(repository.listLastRuns).mockResolvedValue([])
  })
})

describe('runJobNow', () => {
  it('runs a paused one by hand, and leaves it paused', async () => {
    vi.mocked(repository.findDefinition).mockResolvedValue(definitionRow({ enabled: false }))

    await runJobNow(session, PROJECT, DEFINITION)

    expect(submitJob).toHaveBeenCalledTimes(1)
    expect(repository.updateDefinition).not.toHaveBeenCalled()
  })

  it('fires a manual run as the caller', async () => {
    vi.mocked(repository.findDefinition).mockResolvedValue(definitionRow())

    const { run } = await runJobNow(session, PROJECT, DEFINITION)

    expect(run).toEqual({ id: expect.any(String), status: expect.any(String), trigger: 'manual' })
    expect(vi.mocked(repository.insertRun).mock.calls.at(-1)?.[0]).toMatchObject({ triggeredBy: 'user_1' })
  })
})

describe('fireJob', () => {
  it('submits the composed prompt and records ONE running run with the backend id', async () => {
    vi.mocked(previousDecisionsBlock).mockResolvedValue('### PREVIOUS_DECISIONS v1\n- [abgelehnt] zu kurz')

    await fireJob(definitionRow(), 'schedule', 'scheduler')

    const submitted = vi.mocked(submitJob).mock.calls[0][0]
    expect(submitted.input).toContain('Prüf das')
    expect(submitted.input).toContain('PREVIOUS_DECISIONS v1')

    const inserted = vi.mocked(repository.insertRun).mock.calls[0][0]
    expect(submitted.run_id).toBe(inserted.id)
    expect(inserted).toMatchObject({
      definitionId: DEFINITION,
      trigger: 'schedule',
      triggeredBy: 'scheduler',
      status: 'running',
      backendJobId: 'backend-1',
      conversationId: runChatId(inserted.id as string),
      requesterUserId: 'user_1',
      title: 'Wochencheck',
    })
    expect(inserted.plan?.prompt).toContain('PREVIOUS_DECISIONS v1')
  })

  it('names the attached skill in the prompt, as the chat composer does', async () => {
    await fireJob(
      definitionRow({ plan: { prompt: 'Prüf das', skill: skillSnapshot, dataSources: ['knowledge_layer'] } }),
      'manual',
      'user_1',
    )

    const submitted = vi.mocked(submitJob).mock.calls[0][0]
    expect(submitted.input.startsWith('/submission-check Prüf das')).toBe(true)
    expect(submitted.skills).toEqual(['submission-check'])
  })

  it('names the attached skill once when the prompt already invokes it', async () => {
    await fireJob(
      definitionRow({
        plan: { prompt: '/submission-check Prüf das', skill: skillSnapshot, dataSources: ['knowledge_layer'] },
      }),
      'manual',
      'user_1',
    )

    expect(vi.mocked(submitJob).mock.calls[0][0].input.startsWith('/submission-check Prüf das')).toBe(true)
    expect(vi.mocked(submitJob).mock.calls[0][0].input).not.toContain('/submission-check /submission-check')
  })

  it('opens the run’s own chat with the assignment sent automatically, and stores its message on the row', async () => {
    vi.mocked(previousDecisionsBlock).mockResolvedValue('### PREVIOUS_DECISIONS v1')

    await fireJob(definitionRow(), 'schedule', 'scheduler')

    const inserted = vi.mocked(repository.insertRun).mock.calls[0][0]
    const chat = runChatId(inserted.id as string)
    expect(insertConversation).toHaveBeenCalledWith(
      expect.objectContaining({
        id: chat,
        title: 'Wochencheck',
        visibility: 'project',
        jobId: DEFINITION,
        createdBy: 'user_1',
        startedByAgent: true,
      })
    )
    expect(insertMessages).toHaveBeenCalledWith([
      expect.objectContaining({
        conversationId: chat,
        role: 'user',
        content: 'Prüf das',
        metadata: { messageType: 'user', sent_automatically: true },
      }),
    ])
    expect(vi.mocked(insertMessages).mock.calls[0][0][0]).not.toHaveProperty('authorUserId')
    expect(createRunMessage).toHaveBeenCalledWith(chat, inserted.id, { title: 'Wochencheck' })
    expect(inserted.runMessageId).toBe(`msg-${inserted.id}`)
  })

  it('fires twice into two chats', async () => {
    const definition = definitionRow({ trigger: 'schedule', scheduleCron: '0 8 * * 1' })
    await fireJob(definition, 'schedule', 'scheduler')
    await fireJob(definition, 'schedule', 'scheduler')

    const chats = vi.mocked(insertConversation).mock.calls.map((call) => call[0].id)
    expect(new Set(chats).size).toBe(2)
    expect(vi.mocked(createRunMessage).mock.calls.map((call) => call[0])).toEqual(chats)
  })

  it('hands the run the previous result after the instructions, within the room the input leaves', async () => {
    vi.mocked(previousResultBlock).mockResolvedValue('### PREVIOUS_RESULT v1\nDrei Pläne')

    await fireJob(definitionRow(), 'schedule', 'scheduler')

    const { input } = vi.mocked(submitJob).mock.calls[0][0]
    expect(input.endsWith('### PREVIOUS_RESULT v1\nDrei Pläne')).toBe(true)
    expect(input.length).toBeLessThanOrEqual(AGENT_RUN_INPUT_MAX_CHARS)
    const room = vi.mocked(previousResultBlock).mock.calls[0][1]
    expect(room + input.indexOf('### PREVIOUS_RESULT')).toBe(AGENT_RUN_INPUT_MAX_CHARS)
    expect(vi.mocked(insertMessages).mock.calls[0][0][0].content).not.toContain('PREVIOUS_RESULT')
  })

  it('keeps no chat of a run whose submission is refused', async () => {
    vi.mocked(submitJob).mockRejectedValue(new JobSubmitSkippedError('org job cap reached', 60))

    await fireJob(definitionRow(), 'schedule', 'scheduler')

    const inserted = vi.mocked(repository.insertRun).mock.calls[0][0]
    expect(createRunMessage).not.toHaveBeenCalled()
    expect(deleteConversationInOrg).toHaveBeenCalledWith(runChatId(inserted.id as string), inserted.organizationId)
    expect(inserted).toMatchObject({ conversationId: null, runMessageId: null })
  })

  it('records a fire the backend queued as a queued run, not a skipped one', async () => {
    vi.mocked(submitJob).mockResolvedValue({ jobId: 'backend-1', queued: true })

    const run = await fireJob(definitionRow(), 'schedule', 'scheduler')

    expect(run.status).toBe('queued')
    expect(vi.mocked(repository.insertRun).mock.calls[0][0]).toMatchObject({
      status: 'queued',
      backendJobId: 'backend-1',
      startedAt: null,
    })
  })

  it('records a queued fire as running when it has no message for the worker to start it through', async () => {
    vi.mocked(submitJob).mockResolvedValue({ jobId: 'backend-1', queued: true })
    vi.mocked(createRunMessage).mockResolvedValueOnce(null as never)

    const run = await fireJob(definitionRow(), 'schedule', 'scheduler')

    expect(run.status).toBe('running')
  })

  it('sends a scheduled fire as bulk and a manual one as interactive', async () => {
    await fireJob(definitionRow(), 'schedule', 'scheduler')
    await fireJob(definitionRow(), 'manual', 'user_1')

    const priorities = vi.mocked(submitJob).mock.calls.map((call) => call[0].priority)
    expect(priorities).toEqual(['bulk', 'interactive'])
  })

  it('records a skipped fire as a visible run instead of losing it', async () => {
    vi.mocked(submitJob).mockRejectedValue(new JobSubmitSkippedError('org job cap reached', 60))

    const run = await fireJob(definitionRow(), 'schedule', 'scheduler')

    expect(run.status).toBe('skipped')
    expect(run.error).toContain('org job cap reached')
    expect(run.error).toContain('retry after 60s')
    expect(vi.mocked(repository.insertRun).mock.calls[0][0].backendJobId).toBeNull()
  })

  it('records a submission error as a run too', async () => {
    vi.mocked(submitJob).mockRejectedValue(new JobSubmitError('backend unreachable', 502))

    const run = await fireJob(definitionRow(), 'manual', 'user_1')

    expect(run.status).toBe('error')
    expect(run.error).toBe('backend unreachable')
  })

  it('keeps the chat of a run that was submitted, even when recording the run fails', async () => {
    vi.mocked(deleteConversationInOrg).mockClear()
    vi.mocked(repository.insertRun).mockRejectedValueOnce(new Error('db gone'))

    await expect(fireJob(definitionRow(), 'schedule', 'scheduler')).rejects.toThrow('db gone')

    expect(deleteConversationInOrg).not.toHaveBeenCalled()
    expect(repository.insertRun).toHaveBeenCalledTimes(1)
  })

  it('turns an unexpected context failure into an error run rather than a throw', async () => {
    vi.mocked(previousDecisionsBlock).mockRejectedValue(new Error('db gone'))

    const run = await fireJob(definitionRow(), 'schedule', 'scheduler')

    expect(run.status).toBe('error')
    expect(run.error).toBe('db gone')
  })
})

describe('a scheduled run that cannot start yet', () => {
  const until = new Date('2026-12-07T08:01:00.000Z')
  const mayWait = { waitUntil: () => until }
  const away = new JobSubmitError('no healthy upstream', 503, true)

  it.each([
    ['the queue is full', new JobSubmitSkippedError('cap', 30, true)],
    ['nobody answered', away],
  ])('waits without a trace while %s', async (_why, error) => {
    vi.mocked(submitJob).mockRejectedValueOnce(error)

    await expect(fireScheduledJob(definitionRow(), mayWait)).rejects.toMatchObject({ name: 'RunPostponedError', until })

    expect(repository.insertRun).not.toHaveBeenCalled()
  })

  it('waits too when the project cannot be read, and says so once there is no waiting left', async () => {
    vi.mocked(findProjectInOrg).mockRejectedValueOnce(new Error('connection terminated')).mockRejectedValueOnce(new Error('connection terminated'))

    await expect(fireScheduledJob(definitionRow(), mayWait)).rejects.toBeInstanceOf(RunPostponedError)
    expect(repository.insertRun).not.toHaveBeenCalled()

    await expect(fireScheduledJob(definitionRow(), { waitUntil: () => null })).resolves.toEqual({ fired: false, reason: 'error' })
    expect(vi.mocked(repository.insertRun).mock.calls.at(-1)?.[0]).toMatchObject({ status: 'error', error: 'connection terminated' })
  })

  it('never starts twice what may have arrived, and answers a person at once', async () => {
    vi.mocked(submitJob).mockRejectedValueOnce(new JobSubmitError('reset', 503))
    await expect(fireScheduledJob(definitionRow(), mayWait)).resolves.toMatchObject({ fired: false, reason: 'error' })

    vi.mocked(repository.findDefinition).mockResolvedValue(definitionRow())
    vi.mocked(submitJob).mockRejectedValueOnce(away)
    await expect(runJobNow(session, PROJECT, DEFINITION)).resolves.toMatchObject({ run: { status: 'error' } })
  })
})

describe('fireScheduledJob', () => {
  it('reports disabled without firing', async () => {
    await expect(fireScheduledJob(definitionRow({ enabled: false }))).resolves.toEqual({
      fired: false,
      reason: 'disabled',
    })
    expect(submitJob).not.toHaveBeenCalled()
  })

  it('fails closed when the org feature flag is off — the only schedules gate there is', async () => {
    vi.mocked(isOrgFeatureEnabled).mockResolvedValue(false)

    const result = await fireScheduledJob(definitionRow())

    expect(result).toEqual({ fired: false, reason: 'feature-disabled' })
    expect(isOrgFeatureEnabled).toHaveBeenCalledWith('skills', 'org_1')
    expect(vi.mocked(repository.insertRun).mock.calls[0][0]).toMatchObject({ status: 'skipped' })
  })

  it('skips a schedule where the organization has skills but no task automation', async () => {
    vi.mocked(isOrgFeatureEnabled).mockImplementation(async (flag) => flag === 'skills')

    const result = await fireScheduledJob(definitionRow())

    expect(result).toEqual({ fired: false, reason: 'feature-disabled' })
    expect(isOrgFeatureEnabled).toHaveBeenCalledWith('task-automation', 'org_1')
    expect(submitJob).not.toHaveBeenCalled()
  })

  it('skips a schedule whose project is closed, visibly, and submits nothing (ADR-0090)', async () => {
    vi.mocked(findProjectInOrg).mockResolvedValueOnce({ collectionName: 'proj_x', status: 'closed' } as never)

    const result = await fireScheduledJob(definitionRow({ trigger: 'schedule', scheduleCron: '0 8 * * 1' }))

    expect(result).toEqual({ fired: false, reason: 'project-closed' })
    expect(submitJob).not.toHaveBeenCalled()
    expect(vi.mocked(repository.insertRun).mock.calls[0][0]).toMatchObject({ status: 'skipped', error: 'Project is closed' })
  })

  it('skips a schedule whose project is paused, and resumes nothing until it is active again (ADR-0098)', async () => {
    vi.mocked(findProjectInOrg).mockResolvedValueOnce({ collectionName: 'proj_x', status: 'paused' } as never)

    const result = await fireScheduledJob(definitionRow({ trigger: 'schedule', scheduleCron: '0 8 * * 1' }))

    expect(result).toEqual({ fired: false, reason: 'project-paused' })
    expect(submitJob).not.toHaveBeenCalled()
    expect(vi.mocked(repository.insertRun).mock.calls[0][0]).toMatchObject({ status: 'skipped', error: 'Project is paused' })
  })

  it('skips a schedule whose project is in the recently deleted, so a restore can re-arm it (ADR-0098)', async () => {
    vi.mocked(findProjectInOrg).mockResolvedValueOnce(null)

    const result = await fireScheduledJob(definitionRow({ trigger: 'once', dueAt: new Date('2026-09-01T08:00:00Z') }))

    expect(result).toEqual({ fired: false, reason: 'project-deleted' })
    expect(submitJob).not.toHaveBeenCalled()
    expect(vi.mocked(repository.insertRun).mock.calls[0][0]).toMatchObject({ status: 'skipped', error: 'Project is deleted' })
  })

  it('leaves a turn out, visibly, while the run before it is still in progress', async () => {
    vi.mocked(repository.hasRunInProgress).mockResolvedValueOnce(true)

    expect(await fireScheduledJob(definitionRow({ trigger: 'schedule', scheduleCron: '0 6 * * *' }))).toEqual({ fired: false, reason: 'previous-running' })
    expect(submitJob).not.toHaveBeenCalled()
    expect(repository.insertRun).toHaveBeenCalledWith(expect.objectContaining({ status: 'skipped', error: RUN_REFUSED_BECAUSE.previousRunning }))
  })

  it('starts a one-off even then: it has no next turn to wait for', async () => {
    vi.mocked(repository.hasRunInProgress).mockResolvedValue(true)

    expect(await fireScheduledJob(definitionRow({ trigger: 'once' }))).toMatchObject({ fired: true })
    vi.mocked(repository.hasRunInProgress).mockResolvedValue(false)
  })

  it('fires and reports the backend id', async () => {
    const result = await fireScheduledJob(definitionRow({ trigger: 'schedule', scheduleCron: '0 8 * * 1' }))

    expect(result).toEqual({ fired: true, jobId: 'backend-1' })
  })

  it('opens the chat for the person the automation belongs to, so a private one works on a schedule too', async () => {
    const actingFor: Array<string | null | undefined> = []
    vi.mocked(insertConversation).mockImplementationOnce(async () => {
      const acting = getTenantContext()
      actingFor.push(acting?.kind === 'tenant' ? acting.userId : undefined)
      return { id: 's_conv_1' } as never
    })
    const definition = definitionRow({ trigger: 'schedule', scheduleCron: '0 8 * * 1' })

    await withTenant({ organizationId: 'org_1' }, () => fireScheduledJob(definition))

    expect(actingFor).toEqual([definition.requesterUserId])
  })

  it('reports job_run_started to PostHog, personless, for a run the backend took', async () => {
    await fireScheduledJob(definitionRow({ id: 'def-1', trigger: 'schedule', scheduleCron: '0 8 * * 1' }))

    const recorded = vi.mocked(repository.insertRun).mock.calls[0]?.[0]
    expect(captureServer).toHaveBeenCalledTimes(1)
    expect(captureServer).toHaveBeenCalledWith({
      event: 'job_run_started',
      distinctId: null,
      organizationId: 'org_1',
      properties: { job_id: 'def-1', run_id: recorded?.id, trigger: 'schedule', output: expect.any(String) },
    })
  })

  it('reports no start for a skipped fire', async () => {
    vi.mocked(findProjectInOrg).mockResolvedValueOnce({ collectionName: 'proj_x', status: 'closed' } as never)

    await fireScheduledJob(definitionRow({ trigger: 'schedule', scheduleCron: '0 8 * * 1' }))
    await fireScheduledJob(definitionRow({ enabled: false }))

    expect(captureServer).not.toHaveBeenCalled()
  })

  it('counts a fire the backend queued as fired: a full queue is a wait, not a skip', async () => {
    vi.mocked(submitJob).mockResolvedValue({ jobId: 'backend-1', queued: true })

    const result = await fireScheduledJob(definitionRow({ trigger: 'schedule', scheduleCron: '0 8 * * 1' }))

    expect(result).toEqual({ fired: true, jobId: 'backend-1' })
  })
})

describe('submitAgentRun', () => {
  const spec = {
    organizationId: 'org_1',
    projectId: 'proj_1',
    userId: 'user_1',
    ownerEmail: null,
    title: 'Fluchtwege',
    prompt: 'Fluchtwege prüfen',
    skillSnapshot: null,
    output: 'chat' as const,
    dataSources: null,
    runId: 'run-7',
    conversationId: 's_conv',
  }

  it('carries the Unterlagen of the plan to the worker', async () => {
    const documents = {
      basis: [{ name: 'Einreichplan.pdf', shelf: 'project' as const }],
      excluded: [{ name: 'Altbestand.pdf' }],
    }
    await submitAgentRun({ ...spec, documents })

    const submitted = vi.mocked(submitJob).mock.calls[0][0]
    expect(submitted.run_id).toBe('run-7')
    expect(submitted.documents).toEqual(documents)
  })

  it('sends no documents for a run whose plan names none', async () => {
    await submitAgentRun(spec)

    const submitted = vi.mocked(submitJob).mock.calls[0][0]
    expect(submitted).not.toHaveProperty('documents')
  })

  it('refuses a prompt over the backend ceiling in a sentence, before submitting', async () => {
    const atCeiling = 'x'.repeat(AGENT_RUN_INPUT_MAX_CHARS)
    await submitAgentRun({ ...spec, prompt: atCeiling })
    expect(vi.mocked(submitJob).mock.calls[0][0].input).toBe(atCeiling)

    vi.mocked(submitJob).mockClear()
    const refusal = submitAgentRun({ ...spec, prompt: `${atCeiling}x` })
    await expect(refusal).rejects.toBeInstanceOf(JobSubmitError)
    await expect(refusal).rejects.toThrow(`at most ${AGENT_RUN_INPUT_MAX_CHARS}`)
    expect(submitJob).not.toHaveBeenCalled()
  })

  it('signs an envelope the worker can act on as the requester: the thread and a fresh issuedAt (ADR-0108)', async () => {
    const before = Date.now()
    await submitAgentRun(spec)

    const input = vi.mocked(buildRequestContextWireHeaders).mock.calls[0][0]
    expect(input).toMatchObject({
      organizationId: 'org_1',
      userId: 'user_1',
      projectId: 'proj_1',
      conversationId: 's_conv',
    })
    expect(input.issuedAt).toBeGreaterThanOrEqual(before)
    expect(input.issuedAt).toBeLessThanOrEqual(Date.now())
  })

  it('carries the token budgets too: an organization on its own key counts in tokens (ADR-0053)', async () => {
    vi.mocked(getBudgetStatus).mockResolvedValueOnce({
      remainingOrgUsd: null,
      remainingUserUsd: null,
      remainingProjectUsd: null,
      remainingOrgTokens: 900_000,
      remainingUserTokens: 40_000,
      remainingProjectTokens: 120_000,
    } as Awaited<ReturnType<typeof getBudgetStatus>>)
    await submitAgentRun(spec)

    const input = vi.mocked(buildRequestContextWireHeaders).mock.calls[0][0]
    expect(input.budget).toMatchObject({
      remainingOrgTokens: 900_000,
      remainingUserTokens: 40_000,
      remainingProjectTokens: 120_000,
    })
  })

  it('decides a run as a run, in its conversation, so it never searches a restricted folder (ADR-0087, ADR-0194)', async () => {
    await submitAgentRun(spec)

    expect(vi.mocked(resolveConversationContext).mock.calls[0]?.[1]).toMatchObject({ kind: 'run', projectId: spec.projectId })
    expect(vi.mocked(buildRequestContextWireHeaders).mock.calls[0][0].collectionScope).toEqual([
      { collection: 'base_corpus', shelf: 'base' },
      { collection: 'proj_x', shelf: 'project' },
    ])
    expect(vi.mocked(submitJob).mock.calls[0][0]).not.toHaveProperty('collection_scope')
  })

  it('refuses a run whose requester is no longer a member, and submits nothing', async () => {
    const { resolvePinnedRequesterSessionStrict } = await import('@/lib/auth/pinned-session')
    vi.mocked(resolvePinnedRequesterSessionStrict).mockResolvedValueOnce(null)

    await expect(submitAgentRun(spec)).rejects.toBeInstanceOf(JobSubmitSkippedError)
    expect(submitJob).not.toHaveBeenCalled()
    expect(resolveConversationContext).not.toHaveBeenCalled()
  })

  it('refuses a run whose requester can no longer open the project, and tries again later when that cannot be read', async () => {
    runOwner.ownerGone.mockResolvedValueOnce(RUN_REFUSED_BECAUSE.requesterLeftProject)
    await expect(submitAgentRun(spec)).rejects.toMatchObject({ message: RUN_REFUSED_BECAUSE.requesterLeftProject, surelyNotStarted: false })
    runOwner.ownerGone.mockRejectedValueOnce(new Error('directory away'))
    await expect(submitAgentRun(spec)).rejects.toMatchObject({ name: 'JobSubmitSkippedError', surelyNotStarted: true })
    expect(submitJob).not.toHaveBeenCalled()
  })

  it('decides a run whose chat is in another project, or in none, as a run without a conversation', async () => {
    await submitAgentRun({ ...spec, conversationId: 's_elsewhere' })

    expect(vi.mocked(resolveConversationContext).mock.calls[0]?.[1]).toMatchObject({ kind: 'run', conversationId: undefined })
    expect(vi.mocked(buildRequestContextWireHeaders).mock.calls[0][0].conversationId).toBeNull()
    expect(vi.mocked(submitJob).mock.calls[0][0].conversation_id).toBe('s_elsewhere')
  })
})
