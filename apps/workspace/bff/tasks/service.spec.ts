/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./repository', () => ({
  insertRun: vi.fn(),
  findRunByBackendJobId: vi.fn(),
  findRunInProject: vi.fn(),
  updateRun: vi.fn(),
  closeActiveRun: vi.fn(),
  listRejectedReviewsForDefinition: vi.fn(),
  findPreviousResult: vi.fn(),
  findRunById: vi.fn(),
}))
vi.mock('@/lib/conversations/draft-backend', () => ({ listDraftPathsInBackend: vi.fn() }))
vi.mock('./basis-access', () => ({ readableBasis: vi.fn(async () => new Map()), sessionBasisReader: vi.fn((session: { userId: string }, projectId: string) => ({ userId: session.userId, projectId })) }))
vi.mock('@/lib/sharing/directory', () => ({ resolvePeople: vi.fn(async () => new Map()) }))
const projectManagers = vi.hoisted(() => vi.fn(async (): Promise<string[]> => []))
vi.mock('@/lib/sharing/project-managers', () => ({ projectManagers }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/lib/auth/pinned-session', () => ({ resolvePinnedRequesterSessionStrict: vi.fn() }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('@/lib/documents/agent-document', () => ({ fileAgentDocumentDraft: vi.fn() }))
vi.mock('@/lib/documents/lifecycle', () => ({
  replaceVersionContent: vi.fn(),
  transitionDocumentVersion: vi.fn(),
}))
vi.mock('@/lib/documents/revision', () => ({ openDraftForRevision: vi.fn() }))
vi.mock('@/lib/documents/repository', () => ({ findDocumentInOrg: vi.fn() }))
vi.mock('@/lib/inbox/service', () => ({ emitInboxItems: vi.fn(), holdsUnsettledItemOfMatter: vi.fn(async () => false) }))
vi.mock('@/lib/runs/service', () => ({ settleRunLedger: vi.fn() }))
const captureServer = vi.hoisted(() => vi.fn(() => true))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer }))

import { NotFoundError } from '@/lib/api/errors'
import { recordAuditEvent } from '@/lib/audit/service'
import { listDraftPathsInBackend } from '@/lib/conversations/draft-backend'
import { resolvePinnedRequesterSessionStrict } from '@/lib/auth/pinned-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { SCHEDULE_SKIPPED_BECAUSE } from '@/lib/projects/project-status'
import { RUN_REFUSED_BECAUSE } from './run-refusals'
import type { TaskRun } from '@/lib/db/schema/task-model'
import { fileAgentDocumentDraft } from '@/lib/documents/agent-document'
import { replaceVersionContent, transitionDocumentVersion } from '@/lib/documents/lifecycle'
import { findDocumentInOrg } from '@/lib/documents/repository'
import { openDraftForRevision } from '@/lib/documents/revision'
import { emitInboxItems, holdsUnsettledItemOfMatter } from '@/lib/inbox/service'
import { settleRunLedger } from '@/lib/runs/service'
import type { SkillSnapshot } from '@/lib/skills/types'
import * as repository from './repository'
import {
  completeRunForOutcome,
  PREVIOUS_DECISIONS_HEADER,
  previousDecisionsBlock,
  PREVIOUS_RESULT_HEADER,
  PREVIOUS_RESULT_MAX_CHARS,
  previousResultBlock,
  announceScheduledRunNotStarted,
  recordRunOutcome,
  toTaskRunViews,
} from './service'
import { readableBasis } from './basis-access'
import { reviewTask } from './review'

const emptySkill = {} as SkillSnapshot

const definition = {
  id: 'job-1',
  organizationId: 'org_1',
  plan: {},
}

const run = {
  id: 'run-1',
  definitionId: 'job-1',
  organizationId: 'org_1',
  projectId: 'proj-1',
  kind: 'deep-research',
  title: 'Wochenbericht Brandschutz',
  plan: { prompt: 'Prüfe …', skill: emptySkill, dataSources: ['knowledge_layer'] },
  requesterUserId: 'user_owner',
  requesterEmail: 'owner@example.test',
  trigger: 'schedule',
  status: 'running',
  backendJobId: 'backend-job-1',
  conversationId: null,
  skillSnapshot: emptySkill,
} as unknown as TaskRun

const pinned = {
  userId: 'user_owner',
  email: 'owner@example.test',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'member',
  permissions: ['project:documents:write', 'project:documents:generate'],
  featureFlags: null,
  accessToken: '',
  name: null,
} as AuthorizedSession

function storedRow(start: Partial<TaskRun>): () => TaskRun {
  let row = { ...run, ...start } as TaskRun
  const write = (patch: Partial<TaskRun>) => (row = { ...row, ...patch } as TaskRun)
  vi.mocked(repository.findRunById).mockImplementation(async () => row)
  vi.mocked(repository.updateRun).mockImplementation(async (_id, _org, patch) => write(patch as Partial<TaskRun>))
  vi.mocked(repository.closeActiveRun).mockImplementation(async (_id, _org, patch) =>
    row.status === 'queued' || row.status === 'running' ? write(patch as Partial<TaskRun>) : null,
  )
  return () => row
}

beforeEach(() => {
  vi.clearAllMocks()
  storedRow({})
  vi.mocked(repository.insertRun).mockImplementation(async (values) => ({ ...run, ...values }) as TaskRun)
  vi.mocked(resolvePinnedRequesterSessionStrict).mockResolvedValue(pinned)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

async function complete(...args: Parameters<typeof completeRunForOutcome>) {
  const completed = await completeRunForOutcome(...args)
  if (!completed) throw new Error('another ending stands; nothing was completed')
  return completed
}

describe('completeRunForOutcome', () => {
  it('closes a late deep-research outcome and files nothing: the report is no longer written', async () => {
    const escalated = { ...run, definitionId: null, conversationId: 's_conv', runMessageId: 'msg-1' } as TaskRun

    const result = await complete(escalated, { status: 'success', report: '# Bericht' })

    expect(result.filed).toBeNull()
    expect(result.run.status).toBe('succeeded')
    expect(result.run.filingStatus).toBeUndefined()
    expect(repository.updateRun).not.toHaveBeenCalledWith('run-1', 'org_1', expect.objectContaining({ filingStatus: 'queued' }))

    await recordRunOutcome(escalated, { status: 'success', report: '# Bericht' })
    const emitted = vi.mocked(emitInboxItems).mock.calls.at(-1)?.[0]?.[0]
    expect(emitted?.payload).toMatchObject({ jobId: null, runId: 'run-1', runMessageId: 'msg-1', filedDocumentId: null })
  })

  it('closes a failed run without filing anything', async () => {
    const result = await complete(run, { status: 'failure', error: 'Budget exhausted' })

    expect(result.run.status).toBe('failed')
    expect(result.run.error).toBe('Budget exhausted')
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'task.completed', metadata: expect.objectContaining({ status: 'failed' }) })
    )
  })

  it('files nothing for a chat run, whose result is its conversation', async () => {
    const chat = { ...run, kind: 'chat' } as TaskRun

    const result = await complete(chat, { status: 'success', report: 'answer' })

    expect(result.filed).toBeNull()
  })
})

describe('a run whose file waits for approval', () => {
  const brief = { output: { format: 'excel', structure: [] }, rules: [], criteria: [], missing: [], folder: 'Protokolle', scope: 'project' }
  const filing = { ...run, kind: 'chat', conversationId: 's_run_1', plan: { ...run.plan, brief } } as unknown as TaskRun

  it('ends and waits in one write', async () => {
    vi.mocked(listDraftPathsInBackend).mockResolvedValueOnce(['/drafts/Punkteliste.xlsx'])
    await complete(filing, { status: 'success', report: 'Fertig.' })
    expect(vi.mocked(repository.closeActiveRun).mock.calls[0][2]).toMatchObject({ status: 'succeeded', filingStatus: 'awaiting_approval' })
  })

  it('ends without waiting when it wrote no file', async () => {
    vi.mocked(listDraftPathsInBackend).mockResolvedValueOnce([])
    const { run: ended } = await complete(filing, { status: 'success', report: 'Diese Woche gibt es keine offenen Punkte.' })
    expect([ended.status, ended.filingStatus]).toEqual(['succeeded', undefined])
  })

  it('stays open while its files cannot be listed, so the approval is not lost', async () => {
    vi.mocked(listDraftPathsInBackend).mockRejectedValueOnce(new Error('drafts down'))
    await expect(completeRunForOutcome(filing, { status: 'success', report: 'Fertig.' })).rejects.toThrow('drafts down')
    expect(repository.closeActiveRun).not.toHaveBeenCalled()
  })
})

describe('reviewTask', () => {
  const reviewer = { ...pinned, userId: 'user_reviewer', email: 'reviewer@example.test' } as AuthorizedSession

  it('records the decision, the reason and who decided', async () => {
    vi.mocked(repository.findRunInProject).mockResolvedValueOnce({ ...run, status: 'succeeded' } as TaskRun)

    const reviewed = await reviewTask(reviewer, 'proj-1', 'run-1', {
      decision: 'rejected',
      reason: 'Atrium ist OIB 2.3, siehe Entscheidung vom 12.08.',
    })

    expect(requireProjectAccess).toHaveBeenCalledWith(reviewer, 'proj-1', 'project:edit')
    expect(reviewed.review).toBe('rejected')
    expect(reviewed.reviewReason).toBe('Atrium ist OIB 2.3, siehe Entscheidung vom 12.08.')
    expect(reviewed.reviewedBy).toBe('user_reviewer')
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'task.reviewed', metadata: expect.objectContaining({ decision: 'rejected', withReason: true }) })
    )
  })

  it('refuses to review a run that is still running', async () => {
    vi.mocked(repository.findRunInProject).mockResolvedValueOnce(run)

    await expect(reviewTask(reviewer, 'proj-1', 'run-1', { decision: 'accepted' })).rejects.toMatchObject({ status: 409 })
  })

  it('is a 404 for a run outside the project', async () => {
    vi.mocked(repository.findRunInProject).mockResolvedValueOnce(null)

    await expect(reviewTask(reviewer, 'proj-1', 'run-x', { decision: 'accepted' })).rejects.toBeInstanceOf(NotFoundError)
  })
})

describe('previousResultBlock', () => {
  const runAt = new Date('2026-12-14T07:00:00Z')

  it('quotes the last result with its date, as something to compare with', async () => {
    vi.mocked(repository.findPreviousResult).mockResolvedValueOnce({ runAt, report: 'Drei neue Pläne.' })

    const block = await previousResultBlock(definition, 48_000)

    expect(repository.findPreviousResult).toHaveBeenCalledWith('job-1', 'org_1', false)
    expect(block.startsWith(`### ${PREVIOUS_RESULT_HEADER}`)).toBe(true)
    expect(block).toContain('2026-12-14T07:00:00.000Z')
    expect(block).toContain('<previous_result>\nDrei neue Pläne.\n</previous_result>')
  })

  it('stays within its bound and within the room, and is left out when there is hardly any', async () => {
    const report = 'x'.repeat(100_000)
    vi.mocked(repository.findPreviousResult).mockResolvedValue({ runAt, report })

    expect((await previousResultBlock(definition, 48_000)).match(/x+/)?.[0]).toHaveLength(PREVIOUS_RESULT_MAX_CHARS)
    expect((await previousResultBlock(definition, 2_000)).length).toBeLessThanOrEqual(2_000)
    expect(await previousResultBlock(definition, 600)).toBe('')
  })

  it('is empty on the first run, and never stops a run from firing', async () => {
    vi.mocked(repository.findPreviousResult).mockResolvedValueOnce(null)
    expect(await previousResultBlock(definition, 48_000)).toBe('')

    vi.mocked(repository.findPreviousResult).mockRejectedValueOnce(new Error('db gone'))
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(await previousResultBlock(definition, 48_000)).toBe('')
  })
})

describe('previousDecisionsBlock', () => {
  it('quotes earlier rejections verbatim, newest first, under a versioned header', async () => {
    vi.mocked(repository.listRejectedReviewsForDefinition).mockResolvedValueOnce([
      { id: 't2', reviewReason: 'Atrium ist OIB 2.3.', reviewedAt: new Date('2026-09-01T10:00:00Z'), reviewedBy: 'u' },
      { id: 't1', reviewReason: 'Bundesland fehlt.', reviewedAt: null, reviewedBy: 'u' },
    ])

    const block = await previousDecisionsBlock(definition)

    expect(repository.listRejectedReviewsForDefinition).toHaveBeenCalledWith('job-1', 'org_1')
    expect(block.startsWith(`### ${PREVIOUS_DECISIONS_HEADER}`)).toBe(true)
    expect(block).toContain('- [abgelehnt, 2026-09-01] Atrium ist OIB 2.3.')
    expect(block).toContain('- [abgelehnt] Bundesland fehlt.')
  })

  it('is empty when nothing was rejected', async () => {
    vi.mocked(repository.listRejectedReviewsForDefinition).mockResolvedValueOnce([])

    expect(await previousDecisionsBlock(definition)).toBe('')
  })

  it('never stops a run from firing', async () => {
    vi.mocked(repository.listRejectedReviewsForDefinition).mockRejectedValueOnce(new Error('db gone'))
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    expect(await previousDecisionsBlock(definition)).toBe('')
  })
})

const delegated = (overrides: Partial<TaskRun> = {}): TaskRun => {
  const row = {
    ...run,
    kind: 'document',
    trigger: 'delegated',
    title: 'Dokument: Aktenvermerk Fluchtweg',
    conversationId: 's_conv_2',
    plan: { prompt: 'Schreibe …', skill: emptySkill, dataSources: null, goal: 'Schreib den Aktenvermerk' },
    ...overrides,
  } as TaskRun
  storedRow(row)
  return row
}

describe('completeRunForOutcome, by kind', () => {
  it('files a `document` run as a new draft and submits it to the requester', async () => {
    vi.mocked(fileAgentDocumentDraft).mockResolvedValue({
      documentId: 'doc-7',
      version: { id: 'ver-1' } as never,
      alreadyFiled: false,
      folderId: null,
    })
    vi.mocked(findDocumentInOrg).mockResolvedValue({ filename: 'aktenvermerk-2026-09-10.md' } as never)

    const { filed } = await complete(delegated(), { status: 'success', report: '# Aktenvermerk' })

    expect(vi.mocked(fileAgentDocumentDraft).mock.calls[0][0]).toMatchObject({
      projectId: 'proj-1',
      ref: 'task-run-1',
      content: '# Aktenvermerk',
      actingHuman: false,
    })
    expect(transitionDocumentVersion).toHaveBeenCalledWith(expect.anything(), 'doc-7', 'ver-1', 'submit', {
      reviewerUserIds: ['user_owner'],
      actingHuman: false,
    })
    expect(filed).toEqual({ documentId: 'doc-7', filename: 'aktenvermerk-2026-09-10.md' })
  })

  it('does not submit a `document` run twice when the reference was already filed', async () => {
    vi.mocked(fileAgentDocumentDraft).mockResolvedValue({
      documentId: 'doc-7',
      version: { id: 'ver-1' } as never,
      alreadyFiled: true,
      folderId: null,
    })
    vi.mocked(findDocumentInOrg).mockResolvedValue({ filename: 'aktenvermerk-2026-09-10.md' } as never)

    await complete(delegated(), { status: 'success', report: '# Aktenvermerk' })
    expect(transitionDocumentVersion).not.toHaveBeenCalled()
  })

  it('does not file again for a repeated report, and keeps naming the document it filed', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue({ filename: 'aktenvermerk.md' } as never)
    const filed = delegated({ kind: 'revision', status: 'succeeded', filingStatus: 'filed', filedDocumentId: 'doc-7' })

    const result = await complete(filed, { status: 'success', report: '# Aktenvermerk' })

    expect(result.filed).toEqual({ documentId: 'doc-7', filename: 'aktenvermerk.md' })
    expect(openDraftForRevision).not.toHaveBeenCalled()
    expect(repository.updateRun).not.toHaveBeenCalled()
  })

  it('says in the inbox that the result could not be filed', async () => {
    vi.mocked(fileAgentDocumentDraft).mockRejectedValue(new Error('file service 502'))

    await recordRunOutcome(delegated(), { status: 'success', report: '# Aktenvermerk' })

    expect(vi.mocked(emitInboxItems).mock.calls[0]?.[0]?.[0]?.payload).toMatchObject({ variant: 'not_filed', filedDocumentId: null })
  })

  it('writes a `revision` run over the open draft of the SAME document and submits it back', async () => {
    vi.mocked(openDraftForRevision).mockResolvedValue({
      version: { id: 'ver-2', contentHash: 'sha256:abc' } as never,
      filename: 'befund.md',
      reviewers: ['user_reviewer'],
    })
    vi.mocked(replaceVersionContent).mockResolvedValue({ id: 'ver-2' } as never)

    const revision = delegated({
      kind: 'revision',
      plan: {
        prompt: 'Überarbeite …',
        skill: emptySkill,
        dataSources: null,
        goal: 'Die Fluchtweglänge stimmt nicht',
        subject: { documentId: 'doc-3', versionId: 'ver-1', comment: 'Die Fluchtweglänge stimmt nicht' },
      },
    })

    const { filed } = await complete(revision, { status: 'success', report: '# Befund, überarbeitet' })

    expect(vi.mocked(replaceVersionContent).mock.calls[0].slice(1)).toEqual([
      'doc-3',
      'ver-2',
      '# Befund, überarbeitet',
      'sha256:abc',
      { actingHuman: false, supplier: 'agent' },
    ])
    expect(transitionDocumentVersion).toHaveBeenCalledWith(
      expect.anything(),
      'doc-3',
      'ver-2',
      'submit',
      { reviewerUserIds: ['user_reviewer'], actingHuman: false },
    )
    expect(filed).toEqual({ documentId: 'doc-3', filename: 'befund.md' })
    expect(fileAgentDocumentDraft).not.toHaveBeenCalled()
  })

  it('records a revision run with no subject as a failed filing rather than throwing', async () => {
    const broken = delegated({ kind: 'revision', plan: { prompt: 'x', skill: emptySkill, dataSources: null } })
    const { run: closed } = await complete(broken, { status: 'success', report: '# x' })
    expect(closed.filingStatus).toBe('failed')
  })

  it('files nothing for a `compliance_check` or a `submission_check`', async () => {
    for (const kind of ['compliance_check', 'submission_check'] as const) {
      vi.clearAllMocks()
      const { filed } = await complete(delegated({ kind }), { status: 'success', report: '# Ergebnis' })
      expect(filed).toBeNull()
      expect(fileAgentDocumentDraft).not.toHaveBeenCalled()
    }
  })
})

describe('announceScheduledRunNotStarted', () => {
  const missed = (over: Partial<TaskRun> = {}) => ({ ...run, id: 'run-9', status: 'error', error: 'worker down', ...over }) as TaskRun

  it('tells the requester, with the automation on the row so the next success settles it', async () => {
    await announceScheduledRunNotStarted(missed())

    const [[[emission]]] = vi.mocked(emitInboxItems).mock.calls
    expect(emission).toMatchObject({ recipientUserId: 'user_owner', type: 'task_run.failed', payload: { jobId: 'job-1', runId: 'run-9', variant: 'not_started' } })
  })

  it.each([
    ['they were told and it has not worked since', missed(), true],
    ['the project was paused', missed({ status: 'skipped', error: SCHEDULE_SKIPPED_BECAUSE.paused }), false],
    ['the run before it was still going', missed({ status: 'skipped', error: RUN_REFUSED_BECAUSE.previousRunning }), false],
  ] as const)('says nothing when %s', async (_why, run, told) => {
    vi.mocked(holdsUnsettledItemOfMatter).mockResolvedValueOnce(told)
    await announceScheduledRunNotStarted(run)
    expect(emitInboxItems).not.toHaveBeenCalled()
  })

  const left = (scope: 'me' | 'project', error: string = RUN_REFUSED_BECAUSE.requesterLeft) =>
    missed({ status: 'skipped', error, plan: { ...run.plan, brief: { scope } } as TaskRun['plan'] })

  it('tells whoever manages the project once the creator has left, each of them once', async () => {
    projectManagers.mockResolvedValueOnce(['user_told', 'user_new', 'user_other'])
    vi.mocked(holdsUnsettledItemOfMatter).mockImplementation(async ({ recipientUserId }) => recipientUserId === 'user_told')
    await announceScheduledRunNotStarted(left('project'))
    vi.mocked(holdsUnsettledItemOfMatter).mockImplementation(async () => false)

    const [[emissions]] = vi.mocked(emitInboxItems).mock.calls
    expect(emissions.map(({ recipientUserId, payload }) => [recipientUserId, payload?.variant])).toEqual([['user_new', 'creator_left'], ['user_other', 'creator_left']])
  })

  it('tells them as well when the creator only left the project', async () => {
    projectManagers.mockResolvedValueOnce(['user_manager'])
    await announceScheduledRunNotStarted(left('project', RUN_REFUSED_BECAUSE.requesterLeftProject))
    expect(vi.mocked(emitInboxItems).mock.calls[0][0]).toMatchObject([{ recipientUserId: 'user_manager', payload: { variant: 'creator_left' } }])
  })

  it('tells nobody about a private automation, whose name only its creator may read', async () => {
    projectManagers.mockResolvedValue(['user_manager'])
    await announceScheduledRunNotStarted(left('me'))
    expect(emitInboxItems).not.toHaveBeenCalled()
  })
})

describe('recordRunOutcome', () => {
  it('closes the run and tells the requester, with the run and the thread on the row', async () => {
    vi.mocked(emitInboxItems).mockResolvedValue(1)
    vi.mocked(fileAgentDocumentDraft).mockResolvedValue({
      documentId: 'doc-7',
      version: { id: 'ver-1' } as never,
      alreadyFiled: false,
      folderId: null,
    })
    vi.mocked(findDocumentInOrg).mockResolvedValue({ filename: 'aktenvermerk.md' } as never)

    const { notified, filed } = await recordRunOutcome(delegated(), { status: 'success', report: '# x' })

    expect(notified).toBe(true)
    expect(filed).toEqual({ documentId: 'doc-7', filename: 'aktenvermerk.md' })
    const [[emission]] = vi.mocked(emitInboxItems).mock.calls
    expect(emission[0]).toMatchObject({
      recipientUserId: 'user_owner',
      type: 'task_run.completed',
      resourceType: 'project',
      resourceId: 'proj-1',
      actorUserId: null,
    })
    expect(emission[0].payload).toMatchObject({
      taskId: 'run-1',
      runId: 'run-1',
      conversationId: 's_conv_2',
      filedDocumentId: 'doc-7',
      jobId: 'job-1',
    })
  })

  describe('job_run_finished (PostHog)', () => {
    it('reports how the run ended, as the requester, with ids, statuses and a duration only', async () => {
      vi.mocked(emitInboxItems).mockResolvedValue(1)
      const startedAt = new Date(Date.now() - 90_000)

      await recordRunOutcome(delegated({ startedAt, kind: 'chat' }), {
        status: 'failure',
        error: 'Budget exhausted',
        report: 'Bericht',
      })

      expect(captureServer).toHaveBeenCalledTimes(1)
      const [[sent]] = captureServer.mock.calls as unknown as [[{ properties: Record<string, unknown> }]]
      expect(sent).toMatchObject({
        event: 'job_run_finished',
        distinctId: 'user_owner',
        organizationId: 'org_1',
        properties: { job_id: 'job-1', run_id: 'run-1', status: 'failure', trigger: 'delegated', output: 'chat' },
      })
      expect(sent.properties.duration_ms).toBeGreaterThanOrEqual(90_000)
      expect(sent.properties.duration_ms).toBeLessThan(120_000)
      expect(JSON.stringify(captureServer.mock.calls)).not.toMatch(/Aktenvermerk|Budget exhausted|Bericht|owner@grid/)
    })

    it('reports once: a worker’s retried report finds the run already ended', async () => {
      vi.mocked(emitInboxItems).mockResolvedValue(1)

      storedRow({ status: 'succeeded' })
      await recordRunOutcome({ ...run, status: 'succeeded' } as TaskRun, { status: 'success' })

      expect(captureServer).not.toHaveBeenCalled()
    })

    it('reports a run the reconciler closed, and nothing for one it found already ended', async () => {
      vi.mocked(emitInboxItems).mockResolvedValue(1)
      vi.mocked(repository.closeActiveRun).mockImplementationOnce(
        async (_id, _org, patch) => ({ ...run, ...patch }) as TaskRun,
      )
      await recordRunOutcome({ ...run, status: 'running' } as TaskRun, { status: 'failure' }, { onlyIfActive: true })
      expect(captureServer).toHaveBeenCalledTimes(1)

      captureServer.mockClear()
      vi.mocked(repository.closeActiveRun).mockResolvedValueOnce(null)
      await recordRunOutcome({ ...run, status: 'running' } as TaskRun, { status: 'failure' }, { onlyIfActive: true })
      expect(captureServer).not.toHaveBeenCalled()
    })
  })

  it('settles the run’s block whoever reported the ending, after the row is closed', async () => {
    const row = delegated()
    const order: string[] = []
    vi.mocked(settleRunLedger).mockImplementation(async () => {
      order.push('block')
      return true
    })
    const close = vi.mocked(repository.closeActiveRun).getMockImplementation()
    vi.mocked(repository.closeActiveRun).mockImplementation(async (...args) => {
      order.push('row')
      return close!(...args)
    })

    await recordRunOutcome(row, { status: 'interrupted' })

    expect(settleRunLedger).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'run-1' }),
      { status: 'interrupted' },
      expect.any(Date),
    )
    expect(order).toEqual(['row', 'block'])
  })

  it('tells the requester about a failure too, and files nothing', async () => {
    vi.mocked(emitInboxItems).mockResolvedValue(1)
    await recordRunOutcome(delegated(), { status: 'failure', error: 'Budget exhausted' })

    const [[emission]] = vi.mocked(emitInboxItems).mock.calls
    expect(emission[0].type).toBe('task_run.failed')
    expect(fileAgentDocumentDraft).not.toHaveBeenCalled()
  })

  describe('the first ending stands', () => {
    it('keeps the ending the reconciler recorded when the worker’s success arrives late', async () => {
      const row = storedRow({ status: 'interrupted', error: 'Vom Betrieb abgebrochen.', finishedAt: new Date(0) })

      const result = await recordRunOutcome(run, { status: 'success', report: '# Bericht' })

      expect(row()).toMatchObject({ status: 'interrupted', error: 'Vom Betrieb abgebrochen.', finishedAt: new Date(0) })
      expect(result).toEqual({ notified: false, filed: null, closed: false })
      expect(emitInboxItems).not.toHaveBeenCalled()
      expect(captureServer).not.toHaveBeenCalled()
    })

    it('keeps the worker’s success when a failure for the same run arrives late', async () => {
      const row = storedRow({ status: 'succeeded', finishedAt: new Date(0) })
      await recordRunOutcome(run, { status: 'failure', error: 'Job timed out' })
      expect(row()).toMatchObject({ status: 'succeeded', finishedAt: new Date(0) })
      expect(emitInboxItems).not.toHaveBeenCalled()
    })

    it('settles the block with the ending the row holds, not with the report that lost', async () => {
      storedRow({ status: 'succeeded', finishedAt: new Date(0) })

      await recordRunOutcome(run, { status: 'failure', error: 'Job timed out' }, { onlyIfActive: true })

      expect(settleRunLedger).toHaveBeenCalledTimes(1)
      expect(vi.mocked(settleRunLedger).mock.calls[0]?.[1]).toEqual({ status: 'success' })
    })

    it('a worker repeating the report it already delivered reaches the filing and the inbox again', async () => {
      vi.mocked(emitInboxItems).mockResolvedValue(1)
      const row = storedRow({ status: 'succeeded', finishedAt: new Date(0) })

      const result = await recordRunOutcome(run, { status: 'success', report: '# Bericht' })

      expect(result).toMatchObject({ notified: true, closed: true })
      expect(row().finishedAt).toEqual(new Date(0))
      expect(captureServer).not.toHaveBeenCalled()
    })

    it('still closes the row and tells the requester when the block cannot be written: the heal settles it', async () => {
      vi.mocked(emitInboxItems).mockResolvedValue(1)
      const row = storedRow({ status: 'running' })
      vi.mocked(settleRunLedger).mockRejectedValueOnce(new Error('db down'))

      const result = await recordRunOutcome(run, { status: 'failure', error: 'Budget exhausted' })

      expect(row().status).toBe('failed')
      expect(result).toMatchObject({ notified: true, closed: true })
    })
  })

  describe('onlyIfActive — the run reconciler’s mode', () => {
    it('closes through the conditional write and then does everything the worker’s report does', async () => {
      vi.mocked(emitInboxItems).mockResolvedValue(1)
      vi.mocked(repository.closeActiveRun).mockImplementation(
        async (_id, _org, patch) => ({ ...run, ...patch }) as TaskRun,
      )

      const result = await recordRunOutcome(run, { status: 'success', report: '# Bericht' }, { onlyIfActive: true })

      expect(result.closed).toBe(true)
      expect(repository.closeActiveRun).toHaveBeenCalledWith(
        'run-1',
        'org_1',
        expect.objectContaining({ status: 'succeeded', error: null }),
        undefined,
      )
      expect(recordAuditEvent).toHaveBeenCalledTimes(1)
      expect(emitInboxItems).toHaveBeenCalledTimes(1)
    })

    it('does nothing past the close when the row had already ended — the requester hears once', async () => {
      vi.mocked(repository.closeActiveRun).mockResolvedValue(null)

      const result = await recordRunOutcome(run, { status: 'success', report: '# Bericht' }, { onlyIfActive: true })

      expect(result).toEqual({ notified: false, filed: null, closed: false })
      expect(repository.updateRun).not.toHaveBeenCalled()
      expect(recordAuditEvent).not.toHaveBeenCalled()
      expect(emitInboxItems).not.toHaveBeenCalled()
    })
  })
})

describe('toTaskRunViews', () => {
  it('names no file a run read that this reader may not open', async () => {
    const groundingSnapshot = {
      documents: [{ documentId: 'doc-fees', name: 'Honorar.pdf', versionId: 'v-1', versionNumber: 2, versionLabel: 'Index B', versionAt: null }],
      guidelines: [],
    }
    const reader = { userId: 'user_other', organizationId: 'org_1' } as AuthorizedSession

    const [view] = await toTaskRunViews(reader, 'proj-1', [{ ...run, createdAt: new Date(), plan: { ...run.plan, groundingSnapshot } } as TaskRun])

    expect(readableBasis).toHaveBeenCalledWith({ userId: 'user_other', projectId: 'proj-1' }, [groundingSnapshot])
    expect(view.grounding).toEqual({ documents: [], guidelines: [], hiddenDocuments: 1 })
  })
})
