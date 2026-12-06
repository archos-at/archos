/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/tasks/delegation', () => ({ delegateTask: vi.fn() }))
vi.mock('@/lib/auth/pinned-session', () => ({ resolvePinnedRequesterSession: vi.fn() }))
vi.mock('@/lib/workos/feature-flags', () => ({
  isDeepResearchEnabledForOrg: vi.fn(),
  isTaskAutomationEnabledForOrg: vi.fn(),
}))
vi.mock('@/lib/db/tenant-context', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/tenant-context')>()),
  withTenant: vi.fn(async (_scope: unknown, run: () => Promise<unknown>) => run()),
}))

import { resolvePinnedRequesterSession } from '@/lib/auth/pinned-session'
import { withTenant } from '@/lib/db/tenant-context'
import {
  REQUEST_CONTEXT_HEADER_NAMES,
  buildRequestContextEnvelope,
  REQUEST_CONTEXT_MAX_AGE_MS,
} from '@/lib/request-context'
import { DELEGATABLE_TASK_KINDS } from '@/lib/db/schema/task-model'
import { delegateTask } from '@/lib/tasks/delegation'
import { isTaskAutomationEnabledForOrg } from '@/lib/workos/feature-flags'
import { internalTaskRequestSchema, parseTaskDue } from '@/lib/tasks/wire'
import { POST } from './route'

const SECRET = 'internal-token-for-tests' // pragma: allowlist secret
const PROJECT = '33333333-3333-4333-8333-333333333333'

const session = {
  userId: 'user_requester',
  email: 'r@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'admin' as const,
  permissions: [],
  featureFlags: null,
}

const task = {
  id: 'task-1',
  title: 'Einreichcheck: Bauansuchen Haus A',
  status: 'running',
  conversationId: 's_conv_2',
  deadlineAt: new Date('2026-09-18T23:59:59.999Z'),
}

const oneOffDefinition = {
  id: 'task-1',
  title: 'Einreichcheck: Bauansuchen Haus A',
  dueAt: new Date('2026-09-18T23:59:59.999Z'),
  nextRunAt: null,
}

const scheduledDefinition = {
  ...oneOffDefinition,
  nextRunAt: new Date('2026-09-21T08:00:00.000Z'),
}

function envelopeHeaders(
  overrides: {
    issuedAt?: number
    userId?: string
    organizationId?: string
    projectId?: string | null
    collectionScope?: string[]
  } = {},
) {
  const { header, signature } = buildRequestContextEnvelope(
    {
      organizationId: overrides.organizationId ?? 'org_1',
      userId: overrides.userId ?? 'user_requester',
      ...(overrides.projectId === null ? {} : { projectId: overrides.projectId ?? PROJECT }),
      ...(overrides.collectionScope ? { collectionScope: overrides.collectionScope } : {}),
      conversationId: 's_conv_1',
      issuedAt: overrides.issuedAt ?? Date.now(),
    },
    SECRET,
  )
  return {
    [REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT]: header,
    [REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT_SIG]: signature ?? '',
  }
}

function call(body: unknown, headers: Record<string, string> = envelopeHeaders()) {
  return POST(
    new Request('https://example.test/api/internal/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-grid-internal-token': SECRET, ...headers },
      body: JSON.stringify(body),
    }),
  )
}

const CREATE = { op: 'create', projectId: PROJECT, kind: 'submission_check', goal: 'Prüf die Einreichung' }

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('INTERNAL_API_TOKEN', SECRET)
  vi.mocked(resolvePinnedRequesterSession).mockResolvedValue(session)
  vi.mocked(isTaskAutomationEnabledForOrg).mockResolvedValue(true)
  vi.mocked(delegateTask).mockResolvedValue({ definition: oneOffDefinition, run: task } as never)
})

describe('identity', () => {
  it('refuses a call with no envelope, before it reads the body', async () => {
    const response = await call(CREATE, {})
    expect(response.status).toBe(401)
    expect(delegateTask).not.toHaveBeenCalled()
  })

  it('refuses a tampered signature', async () => {
    const headers = envelopeHeaders()
    headers[REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT_SIG] = 'f'.repeat(64)
    expect((await call(CREATE, headers)).status).toBe(401)
    expect(delegateTask).not.toHaveBeenCalled()
  })

  it('refuses an envelope older than its window', async () => {
    const stale = envelopeHeaders({ issuedAt: Date.now() - REQUEST_CONTEXT_MAX_AGE_MS - 1000 })
    expect((await call(CREATE, stale)).status).toBe(401)
  })

  it('creates the task in the session of the person the ENVELOPE names', async () => {
    await call(CREATE, envelopeHeaders({ userId: 'user_someone_else' }))

    expect(resolvePinnedRequesterSession).toHaveBeenCalledWith({
      userId: 'user_someone_else',
      email: null,
      organizationId: 'org_1',
    })
    expect(vi.mocked(delegateTask).mock.calls[0][0]).toBe(session)
  })

  it('refuses a requester who is no longer a member', async () => {
    vi.mocked(resolvePinnedRequesterSession).mockResolvedValue(null)
    expect((await call(CREATE)).status).toBe(403)
    expect(delegateTask).not.toHaveBeenCalled()
  })
})

describe('tenancy', () => {
  it('opens the tenant slot from the verified envelope, never from the body', async () => {
    await call({ ...CREATE, organizationId: 'org_2' }, envelopeHeaders({ organizationId: 'org_1' }))
    expect(delegateTask).not.toHaveBeenCalled()

    await call(CREATE, envelopeHeaders({ organizationId: 'org_1' }))
    expect(vi.mocked(withTenant).mock.calls[0][0]).toEqual({ organizationId: 'org_1', userId: 'user_requester' })
  })
})

describe('the op set', () => {
  it('is the one asking verb and nothing else', () => {
    expect(internalTaskRequestSchema.options.map((option) => option.shape.op.value)).toEqual(['create'])
  })

  it('no longer takes a research op', async () => {
    expect((await call({ op: 'research', projectId: PROJECT, question: 'Gilt OIB 2?' })).status).toBe(400)
    expect(delegateTask).not.toHaveBeenCalled()
  })

  it('refuses an unknown op and an unknown kind', async () => {
    expect((await call({ ...CREATE, op: 'review' })).status).toBe(400)
    expect((await call({ ...CREATE, kind: 'kostenschaetzung' })).status).toBe(400)
    expect(delegateTask).not.toHaveBeenCalled()
  })

  it('accepts every delegatable kind and no job output', async () => {
    for (const kind of DELEGATABLE_TASK_KINDS) {
      expect((await call({ ...CREATE, kind })).status).toBe(201)
    }
    expect((await call({ ...CREATE, kind: 'deep-research' })).status).toBe(400)
  })
})

describe('the capability gate — the door the agent comes through', () => {
  it('refuses a task when the organization has no task-automation, and creates nothing', async () => {
    vi.mocked(isTaskAutomationEnabledForOrg).mockResolvedValue(false)

    const response = await call(CREATE)

    expect(response.status).toBe(403)
    expect(isTaskAutomationEnabledForOrg).toHaveBeenCalledWith('org_1')
    expect(delegateTask).not.toHaveBeenCalled()
  })
})

describe('the answer', () => {
  it('names the row, the thread and the deadline it actually stored', async () => {
    const response = await call({ ...CREATE, due: '2026-09-18' })

    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({
      taskId: 'task-1',
      kind: 'submission_check',
      title: 'Einreichcheck: Bauansuchen Haus A',
      status: 'running',
      conversationId: 's_conv_2',
      dueAt: '2026-09-18T23:59:59.999Z',
      scheduled: false,
      nextRunAt: null,
    })
  })

  it('answers a cadence with the schedule and its first fire, and no run', async () => {
    vi.mocked(delegateTask).mockResolvedValue({ definition: scheduledDefinition, run: null } as never)

    const response = await call({ ...CREATE, cadence: '0 8 * * 1' })

    expect(response.status).toBe(201)
    expect(await response.json()).toMatchObject({
      taskId: 'task-1',
      status: 'scheduled',
      conversationId: null,
      scheduled: true,
      nextRunAt: '2026-09-21T08:00:00.000Z',
    })
    expect(vi.mocked(delegateTask).mock.calls[0][1]).toMatchObject({
      cadence: { cron: '0 8 * * 1', timezone: undefined },
    })
  })

  it('refuses a cadence with an empty string rather than sending it', async () => {
    expect((await call({ ...CREATE, cadence: '   ' })).status).toBe(400)
  })
})

describe('parseTaskDue', () => {
  it('reads a bare date as the END of that day', () => {
    expect(parseTaskDue('2026-09-18')?.toISOString()).toBe('2026-09-18T23:59:59.999Z')
  })

  it('keeps a full instant as it is, and drops what is not a date at all', () => {
    expect(parseTaskDue('2026-09-18T09:00:00.000Z')?.toISOString()).toBe('2026-09-18T09:00:00.000Z')
    expect(parseTaskDue('bis Freitag')).toBeNull()
    expect(parseTaskDue(undefined)).toBeNull()
  })
})

describe('the project the body names must be the project the envelope names', () => {
  it('queues the work when both agree', async () => {
    expect((await call(CREATE)).status).toBe(201)
  })

  it('refuses a body pointed at a DIFFERENT project, and queues nothing', async () => {
    const other = '99999999-9999-4999-8999-999999999999'
    const response = await call({ ...CREATE, projectId: other })

    expect(response.status).toBe(400)
    expect(delegateTask).not.toHaveBeenCalled()
  })

  it('constrains nothing when the envelope names no project', async () => {
    const other = '99999999-9999-4999-8999-999999999999'
    const response = await call(
      { ...CREATE, projectId: other },
      envelopeHeaders({ projectId: null }),
    )

    expect(response.status).toBe(201)
    expect(vi.mocked(delegateTask).mock.calls[0][1]).toMatchObject({ projectId: other })
  })
})


describe('a turn whose scope could draw on a restricted folder (ADR-0087, ADR-0088)', () => {
  const RESTRICTED = 'proj_3333_r0123456789ab'
  const restrictedTurn = () => envelopeHeaders({ collectionScope: ['base_corpus', 'proj_3333', RESTRICTED] })
  it('hands the delegation the conversation, never the scope: only what was USED confines', async () => {
    await call(CREATE, restrictedTurn())
    expect(vi.mocked(delegateTask).mock.calls[0][1]).toMatchObject({ conversationId: 's_conv_1' })
    expect(vi.mocked(delegateTask).mock.calls[0][1]).not.toHaveProperty('signedRestrictedCollections')
  })

  it('relays the service’s refusal as a typed 403 with its sentence', async () => {
    const { ConversationConfinedError } = await import('@/lib/api/errors')
    vi.mocked(delegateTask).mockRejectedValueOnce(
      new ConversationConfinedError('task', 'Aus dieser Unterhaltung lässt sich keine Aufgabe anlegen.'),
    )
    const response = await call(CREATE, restrictedTurn())
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({
      code: 'CONVERSATION_CONFINED',
      error: 'Aus dieser Unterhaltung lässt sich keine Aufgabe anlegen.',
    })
  })
})
