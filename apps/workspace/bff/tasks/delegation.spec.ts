/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/base-knowledge/context/service', () => ({ knowledgeContextForTurn: vi.fn(async () => undefined) }))
vi.mock('@/lib/conversations/personal-use', () => ({ personalUseOf: vi.fn(async () => null) }))
vi.mock('./repository', () => ({
  insertDefinition: vi.fn(),
  insertDefinitionWithRun: vi.fn(),
  insertRun: vi.fn(),
  updateRun: vi.fn(),
  closeActiveRun: vi.fn(),
  findRunById: vi.fn(),
}))
vi.mock('./run-moves', () => ({ recordSubmission: vi.fn() }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('@/lib/jobs/submit-agent-run', () => ({
  submitAgentRun: vi.fn(),
}))
vi.mock('./run-chat', () => ({ openRunChat: vi.fn(async () => 's_run_chat'), discardRunChat: vi.fn(async () => undefined) }))
vi.mock('@/lib/organizations/time-zone', () => ({ officeTimeZone: vi.fn(async () => 'Europe/Vienna') }))
vi.mock('@/lib/skills/service', () => ({ resolveSkillSnapshot: vi.fn() }))
vi.mock('@/lib/conversations/restricted-use', () => ({
  recordedRestrictedFolders: vi.fn(async () => []),
  recordedSourceProjects: vi.fn(async () => []),
}))
vi.mock('@/lib/authz/folder-access-repository', () => ({ listProjectFolderTree: vi.fn(async () => []) }))
vi.mock('@/lib/documents/repository', () => ({ findProjectDocumentsByFilenames: vi.fn(async () => []) }))

import { ConversationConfinedError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import { recordedRestrictedFolders } from '@/lib/conversations/restricted-use'
import { listProjectFolderTree } from '@/lib/authz/folder-access-repository'
import { findProjectDocumentsByFilenames } from '@/lib/documents/repository'
import { recordAuditEvent } from '@/lib/audit/service'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import type { TaskDefinition, TaskRun } from '@/lib/db/schema/task-model'
import { JobSubmitError } from '@/lib/jobs/backend-client'
import { AGENT_RUN_INPUT_MAX_CHARS } from '@/lib/jobs/types'
import { submitAgentRun } from '@/lib/jobs/submit-agent-run'
import { resolveSkillSnapshot } from '@/lib/skills/service'
import * as repository from './repository'
import { discardRunChat, openRunChat } from './run-chat'
import { recordSubmission } from './run-moves'
import {
  delegateTask,
} from './delegation'
import { PRODUCT_NAME } from '@/lib/brand'

const session = {
  userId: 'user_asker',
  email: 'asker@example.test',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'member',
  permissions: [],
  featureFlags: null,
  accessToken: '',
  name: null,
} as AuthorizedSession

const PROJECT = '3f8b0d2e-0000-4000-8000-000000000001'

let insertedDefinition: TaskDefinition
let insertedRun: TaskRun

function storedRunWrites() {
  vi.mocked(recordSubmission).mockImplementation(async (_id, _org, { status, ...references }) => {
    const starts = status === 'running' && insertedRun.status === 'queued'
    insertedRun = { ...insertedRun, ...references, ...(starts ? { status, startedAt: new Date() } : {}) } as TaskRun
    return insertedRun
  })
  vi.mocked(repository.closeActiveRun).mockImplementation(async (_id, _org, patch) => {
    if (insertedRun.status !== 'queued' && insertedRun.status !== 'running') return null
    insertedRun = { ...insertedRun, ...patch, finishedAt: new Date() } as TaskRun
    return insertedRun
  })
  vi.mocked(repository.findRunById).mockImplementation(async () => insertedRun)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(repository.insertDefinition).mockImplementation(async (values) => {
    insertedDefinition = { ...values, id: 'definition-1', dueAt: values.dueAt ?? null } as TaskDefinition
    return insertedDefinition
  })
  vi.mocked(repository.insertDefinitionWithRun).mockImplementation(async (values, runValues) => {
    insertedDefinition = { ...values, id: 'definition-1', dueAt: values.dueAt ?? null } as TaskDefinition
    insertedRun = {
      ...runValues,
      definitionId: insertedDefinition.id,
      id: 'run-1',
      status: 'queued',
      conversationId: null,
    } as TaskRun
    return { definition: insertedDefinition, run: insertedRun }
  })
  vi.mocked(repository.insertRun).mockImplementation(async (values) => {
    insertedRun = { ...values, id: 'run-1', conversationId: null } as TaskRun
    return insertedRun
  })
  vi.mocked(repository.updateRun).mockImplementation(async (_id, _org, patch) => ({ ...insertedRun, ...patch }) as TaskRun)
  storedRunWrites()
  vi.mocked(openRunChat).mockResolvedValue('s_run_chat')
  vi.mocked(submitAgentRun).mockImplementation(async (spec) => ({
    backendJobId: 'backend-1',
    conversationId: spec.conversationId,
    runMessageId: spec.conversationId ? `msg-${spec.runId}` : null,
    queued: false,
  }))
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.mocked(recordedRestrictedFolders).mockResolvedValue([])
  vi.mocked(listProjectFolderTree).mockResolvedValue([])
  vi.mocked(findProjectDocumentsByFilenames).mockResolvedValue([])
})

describe('delegateTask', () => {
  it('pins the caller as the requester and freezes the goal on the plan', async () => {
    const { run } = await delegateTask(session, { projectId: PROJECT, kind: 'compliance_check', goal: 'Prüf das Haus A' })

    expect(requireProjectAccess).toHaveBeenCalledWith(session, PROJECT, [
      'project:edit',
      'project:documents:write',
    ])
    expect(insertedDefinition.requesterUserId).toBe('user_asker')
    expect(insertedDefinition.requesterEmail).toBe('asker@example.test')
    expect(insertedDefinition.trigger).toBe('once')
    expect(insertedDefinition.plan.goal).toBe('Prüf das Haus A')
    expect(insertedDefinition.plan.prompt).toContain('Prüf das Haus A')
    expect(insertedRun).toMatchObject({
      definitionId: 'definition-1',
      trigger: 'delegated',
      triggeredBy: 'user_asker',
      kind: 'compliance_check',
    })
    expect(run?.status).toBe('running')
  })

  it('records a delegated run the backend queued as queued, not running, and unstarted', async () => {
    vi.mocked(submitAgentRun).mockImplementation(async (spec) => ({
      backendJobId: 'backend-1',
      conversationId: spec.conversationId,
      runMessageId: `msg-${spec.runId}`,
      queued: true,
    }))

    const { run } = await delegateTask(session, { projectId: PROJECT, kind: 'compliance_check', goal: 'Prüf das Haus A' })

    expect(run?.status).toBe('queued')
    expect(run?.startedAt ?? null).toBeNull()
    expect(vi.mocked(recordSubmission).mock.calls[0][2]).toMatchObject({ status: 'queued' })
  })

  it('runs every kind as a chat output, so the work lands in a real thread', async () => {
    await delegateTask(session, { projectId: PROJECT, kind: 'document', goal: 'Schreib den Aktenvermerk' })

    expect(vi.mocked(submitAgentRun).mock.calls[0][0]).toMatchObject({
      organizationId: 'org_1',
      projectId: PROJECT,
      userId: 'user_asker',
      output: 'chat',
      title: 'Dokument: Schreib den Aktenvermerk',
    })
    expect(vi.mocked(repository.insertDefinitionWithRun).mock.calls[0][1]).not.toHaveProperty('conversationId')
    const updated = vi.mocked(recordSubmission).mock.calls[0][2]
    expect(updated).toMatchObject({
      status: 'running',
      backendJobId: 'backend-1',
      conversationId: 's_run_chat',
    })
  })

  it('lands the run in the thread the person was typing in, and records its message', async () => {
    await delegateTask(session, {
      projectId: PROJECT,
      kind: 'document',
      goal: 'Schreib den Aktenvermerk',
      conversationId: 's_live_chat',
    })

    expect(openRunChat).not.toHaveBeenCalled()
    expect(vi.mocked(submitAgentRun).mock.calls[0][0]).toMatchObject({
      conversationId: 's_live_chat',
      runId: 'run-1',
    })
    expect(vi.mocked(recordSubmission).mock.calls[0][2]).toMatchObject({
      conversationId: 's_live_chat',
      runMessageId: 'msg-run-1',
    })
  })

  it('gives a delegation from no chat a chat of its own, opened with the goal', async () => {
    await delegateTask(session, { projectId: PROJECT, kind: 'document', goal: 'Schreib das' })

    expect(openRunChat).toHaveBeenCalledWith(expect.objectContaining({ runId: 'run-1', assignment: 'Schreib das' }))
    expect(vi.mocked(submitAgentRun).mock.calls[0][0]).toMatchObject({
      conversationId: 's_run_chat',
    })
  })

  it('removes the chat of a delegation that could not start, and never the one a person typed in', async () => {
    vi.mocked(submitAgentRun).mockRejectedValue(new JobSubmitError('down', 503))

    await delegateTask(session, { projectId: PROJECT, kind: 'document', goal: 'Schreib das', conversationId: 's_live_chat' })
    expect(discardRunChat).not.toHaveBeenCalled()

    await delegateTask(session, { projectId: PROJECT, kind: 'document', goal: 'Schreib das' })
    expect(discardRunChat).toHaveBeenCalledWith('run-1', 'org_1')
  })

  it('names the submission-check skill in the prompt and pastes no body', async () => {
    await delegateTask(session, { projectId: PROJECT, kind: 'submission_check', goal: 'Prüf die Einreichung' })

    expect(insertedDefinition.plan.prompt).toContain('/submission-check')
    expect(insertedDefinition.plan.prompt).not.toContain('verbindlich')
    expect(resolveSkillSnapshot).not.toHaveBeenCalled()
  })

  it('quotes the version being revised into the prompt, fenced and bounded', async () => {
    await delegateTask(session, {
      projectId: PROJECT,
      kind: 'revision',
      goal: 'Die Fluchtweglänge stimmt nicht',
      subject: { documentId: 'doc-3', versionId: 'ver-1', comment: 'Die Fluchtweglänge stimmt nicht' },
      sourceText: '# Befund\n\nDie Länge beträgt 42 m.',
      requester: { userId: 'user_author', email: null },
    })

    expect(insertedDefinition.plan.prompt).toContain('```markdown')
    expect(insertedDefinition.plan.prompt).toContain('Die Länge beträgt 42 m.')
    expect(insertedDefinition.plan.subject).toEqual({
      documentId: 'doc-3',
      versionId: 'ver-1',
      comment: 'Die Fluchtweglänge stimmt nicht',
    })
    expect(insertedDefinition.requesterUserId).toBe('user_author')
  })

  it('fences a draft that holds a code block of its own with a longer fence', async () => {
    await delegateTask(session, {
      projectId: PROJECT,
      kind: 'revision',
      goal: 'Kürzen',
      subject: { documentId: 'doc-3', versionId: 'ver-1', comment: 'Kürzen' },
      sourceText: '# Befund\n\n```\nA\n```',
    })

    expect(insertedDefinition.plan.prompt).toContain('````markdown\n# Befund\n\n```\nA\n```\n````')
  })

  describe('a document longer than one run can carry', () => {
    const revise = (sourceText: string) =>
      delegateTask(session, {
        projectId: PROJECT,
        kind: 'revision',
        goal: 'Abschnitt 3 präzisieren',
        subject: { documentId: 'doc-3', versionId: 'ver-1', comment: 'Abschnitt 3 präzisieren' },
        sourceText,
      })

    it('never hands the submit route a prompt over its input ceiling', async () => {
      await revise('# Langer Bericht\n\n' + 'Absatz. '.repeat(6_500))

      for (const [spec] of vi.mocked(submitAgentRun).mock.calls) {
        expect(spec.prompt.length).toBeLessThanOrEqual(AGENT_RUN_INPUT_MAX_CHARS)
      }
      expect(insertedDefinition.plan.prompt.length).toBeLessThanOrEqual(AGENT_RUN_INPUT_MAX_CHARS)
    })

    it('is refused on the run in words, not cut: the answer replaces the whole version', async () => {
      const { run } = await revise('# Langer Bericht\n\n' + 'Absatz. '.repeat(6_500) + '\n\n## Anhang')

      expect(submitAgentRun).not.toHaveBeenCalled()
      expect(run?.status).toBe('failed')
      expect(run?.error).toContain('zu lang')
      expect(run?.error).toContain(`„${PRODUCT_NAME} fragen“ am Dokument`)
      expect(insertedDefinition.plan.prompt).not.toContain('Absatz.')
    })

    it('quotes a document that fills the budget exactly, whole', async () => {
      await revise('x')
      const budget = AGENT_RUN_INPUT_MAX_CHARS - (insertedDefinition.plan.prompt.length - 1)
      vi.mocked(submitAgentRun).mockClear()

      const document = '# Bericht\n\n' + 'y'.repeat(budget - '# Bericht\n\n'.length - 1) + 'Z'
      const { run } = await revise(document)

      const submitted = vi.mocked(submitAgentRun).mock.calls[0][0].prompt
      expect(submitted.length).toBe(AGENT_RUN_INPUT_MAX_CHARS)
      expect(submitted).toContain(document)
      expect(run?.status).toBe('running')

      const { run: over } = await revise(`${document}!`)
      expect(over?.status).toBe('failed')
    })
  })

  it('refuses a revision with no version to revise', async () => {
    await expect(
      delegateTask(session, { projectId: PROJECT, kind: 'revision', goal: 'Überarbeite' }),
    ).rejects.toBeInstanceOf(UnprocessableError)
  })

  it('takes a reviewer’s whole comment as the goal, longer than what the delegate route takes', async () => {
    const comment = 'Die Fluchtweglänge stimmt nicht. '.repeat(120).trim()

    const { run } = await delegateTask(session, {
      projectId: PROJECT,
      kind: 'revision',
      goal: comment,
      subject: { documentId: 'doc-3', versionId: 'ver-1', comment },
      sourceText: '# Befund',
    })

    expect(run?.status).toBe('running')
    expect(insertedDefinition.plan.prompt).toContain(comment)
  })

  it('fails a revision whose earlier text could not be read, on the run in words, and submits nothing', async () => {
    const { run } = await delegateTask(session, {
      projectId: PROJECT,
      kind: 'revision',
      goal: 'Abschnitt 3 präzisieren',
      subject: { documentId: 'doc-3', versionId: 'ver-1', comment: 'Abschnitt 3 präzisieren' },
      sourceText: null,
    })

    expect(submitAgentRun).not.toHaveBeenCalled()
    expect(run?.status).toBe('failed')
    expect(run?.error).toContain('ließ sich nicht lesen')
  })

  it('refuses an empty goal before anything is written', async () => {
    await expect(
      delegateTask(session, { projectId: PROJECT, kind: 'document', goal: '   ' }),
    ).rejects.toBeInstanceOf(UnprocessableError)
    expect(repository.insertDefinition).not.toHaveBeenCalled()
  })

  it('records a submission failure ON the run rather than throwing it at the caller', async () => {
    vi.mocked(submitAgentRun).mockRejectedValue(new JobSubmitError('backend unreachable', 502))

    const { run } = await delegateTask(session, { projectId: PROJECT, kind: 'document', goal: 'Schreib das' })

    expect(run?.status).toBe('failed')
    expect(run?.error).toContain('backend unreachable')
  })

  it('does not call a submitted run failed when recording it fails (#723)', async () => {
    vi.mocked(recordSubmission).mockRejectedValue(new Error('connect EHOSTUNREACH 10.0.0.1:5432'))
    vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const { run } = await delegateTask(session, { projectId: PROJECT, kind: 'document', goal: 'Schreib das' })

    expect(run?.status).toBe('running')
    expect(run?.backendJobId).toBeTruthy()
    expect(vi.mocked(recordSubmission).mock.calls.map(([, , submission]) => submission.status)).toEqual(['running'])
    expect(repository.closeActiveRun).not.toHaveBeenCalled()
  })

  it('still returns the failed run when recording the failure fails too', async () => {
    vi.mocked(submitAgentRun).mockRejectedValue(new JobSubmitError('backend unreachable', 502))
    vi.mocked(repository.closeActiveRun).mockRejectedValue(new Error('the database system is shutting down'))
    vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const { run } = await delegateTask(session, { projectId: PROJECT, kind: 'document', goal: 'Schreib das' })

    expect(run?.status).toBe('failed')
  })

  describe('what the submit records follows the run lifecycle', () => {
    function duringTheSubmit(change: Partial<TaskRun>) {
      vi.mocked(submitAgentRun).mockImplementation(async (spec) => {
        insertedRun = { ...insertedRun, ...change } as TaskRun
        return { backendJobId: 'backend-1', conversationId: spec.conversationId, runMessageId: `msg-${spec.runId}`, queued: change.status === 'running' }
      })
    }

    it('never writes a status past the lifecycle: no unconditional update carries one', async () => {
      await delegateTask(session, { projectId: PROJECT, kind: 'document', goal: 'Schreib das' })

      const statusWrites = vi.mocked(repository.updateRun).mock.calls.filter(([, , patch]) => 'status' in patch)
      expect(statusWrites).toEqual([])
      expect(recordSubmission).toHaveBeenCalledTimes(1)
    })

    it('keeps the ending of a row the kill switch closed during the submit, and still records the job', async () => {
      duringTheSubmit({ status: 'interrupted', error: 'Abgebrochen.' })

      const { run } = await delegateTask(session, { projectId: PROJECT, kind: 'document', goal: 'Schreib das' })

      expect(run).toMatchObject({ status: 'interrupted', error: 'Abgebrochen.', backendJobId: 'backend-1' })
    })

    it('does not put a run the worker already started back to queued', async () => {
      const startedAt = new Date('2026-11-11T10:00:00.000Z')
      duringTheSubmit({ status: 'running', startedAt })

      const { run } = await delegateTask(session, { projectId: PROJECT, kind: 'document', goal: 'Schreib das' })

      expect(run).toMatchObject({ status: 'running', startedAt, backendJobId: 'backend-1' })
    })

    it('keeps the ending that stands when the submit fails on a row already ended', async () => {
      vi.mocked(submitAgentRun).mockImplementation(async () => {
        insertedRun = { ...insertedRun, status: 'interrupted', error: 'Abgebrochen.' } as TaskRun
        throw new JobSubmitError('backend unreachable', 502)
      })

      const { run } = await delegateTask(session, { projectId: PROJECT, kind: 'document', goal: 'Schreib das' })

      expect(run).toMatchObject({ status: 'interrupted', error: 'Abgebrochen.' })
    })
  })

  it('audits the creation as `task.created`, with the trigger named', async () => {
    await delegateTask(session, { projectId: PROJECT, kind: 'compliance_check', goal: 'Prüf das' })
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'task.created',
        targetType: 'task',
        targetId: 'run-1',
        metadata: expect.objectContaining({ kind: 'compliance_check', trigger: 'delegated' }),
      }),
    )
  })
})

describe('a one-off with a deadline', () => {
  it('keeps the office’s time zone with it, so the deadline reads as the day that was asked', async () => {
    const dueAt = new Date('2026-09-18T21:59:59.999Z')
    await delegateTask(session, { projectId: PROJECT, kind: 'document', goal: 'Prüf das', dueAt })

    expect(insertedDefinition).toMatchObject({ trigger: 'once', dueAt, scheduleTimezone: 'Europe/Vienna', nextRunAt: null })
  })
})

describe('a cadence turns the delegation into a schedule', () => {
  it('creates a recurring definition and dispatches nothing', async () => {
    const result = await delegateTask(session, {
      projectId: PROJECT,
      kind: 'document',
      goal: 'Prüf das jeden Montag',
      cadence: { cron: '0 8 * * 1' },
    })

    expect(insertedDefinition).toMatchObject({
      trigger: 'schedule',
      scheduleCron: '0 8 * * 1',
      scheduleTimezone: 'Europe/Vienna',
      dueAt: null,
    })
    expect(insertedDefinition.nextRunAt).toBeInstanceOf(Date)
    expect(result.run).toBeNull()
    expect(repository.insertDefinitionWithRun).not.toHaveBeenCalled()
    expect(submitAgentRun).not.toHaveBeenCalled()
  })

  it('refuses a cadence from a requester without project:skills:manage, creating nothing', async () => {
    vi.mocked(requireProjectAccess)
      .mockResolvedValueOnce({ role: 'project-admin' } as never)
      .mockRejectedValueOnce(new NotFoundError('Project not found'))

    await expect(
      delegateTask(session, {
        projectId: PROJECT,
        kind: 'document',
        goal: 'Prüf das jeden Montag',
        cadence: { cron: '0 8 * * 1' },
      }),
    ).rejects.toThrow('project:skills:manage')

    expect(repository.insertDefinition).not.toHaveBeenCalled()
    expect(submitAgentRun).not.toHaveBeenCalled()
  })

  it('refuses a delegation that is both one-off and recurring', async () => {
    await expect(
      delegateTask(session, {
        projectId: PROJECT,
        kind: 'document',
        goal: 'Prüf das',
        dueAt: new Date('2026-09-18T23:59:59Z'),
        cadence: { cron: '0 8 * * 1' },
      }),
    ).rejects.toBeInstanceOf(UnprocessableError)
    expect(repository.insertDefinition).not.toHaveBeenCalled()
  })
})

describe('what a delegated run is told to produce', () => {
  it('never tells a `document` or `revision` run to call the filing tools', async () => {
    for (const kind of ['document', 'revision'] as const) {
      vi.clearAllMocks()
      vi.mocked(repository.insertDefinition).mockImplementation(async (values) => {
        insertedDefinition = { ...values, id: 'definition-1' } as TaskDefinition
        return insertedDefinition
      })
      vi.mocked(repository.insertDefinitionWithRun).mockImplementation(async (values, runValues) => {
        insertedDefinition = { ...values, id: 'definition-1' } as TaskDefinition
        insertedRun = { ...runValues, definitionId: insertedDefinition.id, id: 'run-1' } as TaskRun
        return { definition: insertedDefinition, run: insertedRun }
      })
      vi.mocked(repository.insertRun).mockImplementation(async (values) => {
    insertedRun = { ...values, id: 'run-1', conversationId: null } as TaskRun
    return insertedRun
  })
  vi.mocked(repository.updateRun).mockImplementation(async (_id, _org, patch) => ({ ...insertedRun, ...patch }) as TaskRun)
  storedRunWrites()
      vi.mocked(submitAgentRun).mockResolvedValue({
        backendJobId: 'b',
        conversationId: null,
        runMessageId: null,
        queued: false,
      })
      await delegateTask(session, {
        projectId: PROJECT,
        kind,
        goal: 'Schreib das',
        subject: kind === 'revision' ? { documentId: 'd', versionId: 'v', comment: 'c' } : undefined,
      })
      expect(insertedDefinition.plan.prompt).not.toContain('file_draft')
      expect(insertedDefinition.plan.prompt).not.toContain('submit_draft')
      expect(insertedDefinition.plan.prompt).toContain('Markdown')
    }
  })
})

describe('nothing is handed over from a conversation that drew on a restricted folder (ADR-0087)', () => {
  const THREAD = 's_confined'
  const RESTRICTED = '01234567-89ab-4cde-8f01-23456789abcd'

  it('refuses a task from a thread that recorded a restricted folder, in the reader’s language when one is given', async () => {
    vi.mocked(recordedRestrictedFolders).mockResolvedValue([RESTRICTED])
    const error = await delegateTask(session, {
      projectId: PROJECT,
      kind: 'compliance_check',
      goal: 'Prüf das Haus A',
      conversationId: THREAD,
      locale: 'en',
    }).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(ConversationConfinedError)
    expect((error as ConversationConfinedError).action).toBe('task')
    expect((error as ConversationConfinedError).message).toContain('cannot create an automation')
    expect(repository.insertDefinition).not.toHaveBeenCalled()
    expect(repository.insertDefinitionWithRun).not.toHaveBeenCalled()
  })

  it('still delegates a task nobody typed (a reviewer’s send-back) without asking about a thread', async () => {
    await delegateTask(session, { projectId: PROJECT, kind: 'compliance_check', goal: 'Prüf das Haus A' })
    expect(recordedRestrictedFolders).not.toHaveBeenCalled()
    expect(repository.insertDefinitionWithRun).toHaveBeenCalled()
  })
})
