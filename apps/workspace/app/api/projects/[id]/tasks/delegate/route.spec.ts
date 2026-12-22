/**
 * @vitest-environment node
 */

import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user_1',
    organizationId: 'org_1',
    email: 'p@example.test',
    role: 'admin',
  }),
}))
vi.mock('@/lib/organizations/time-zone', () => ({ officeTimeZone: vi.fn(async () => 'Europe/London') }))
vi.mock('@/lib/tasks/delegation', () => ({ delegateTask: vi.fn() }))
vi.mock('@/lib/workos/feature-flags', () => ({ isTaskAutomationEnabledForOrg: vi.fn() }))
vi.mock('@/lib/agent-api/acting-session', () => ({ actingTurn: vi.fn() }))

import { ConversationConfinedError, ForbiddenError } from '@/lib/api/errors'
import { actingTurn } from '@/lib/agent-api/acting-session'
import { officeTimeZone } from '@/lib/organizations/time-zone'
import { delegateTask } from '@/lib/tasks/delegation'
import { isTaskAutomationEnabledForOrg } from '@/lib/workos/feature-flags'
import { parseTaskDue } from '@/lib/tasks/wire'
import { POST } from './route'

const PROJECT = '11111111-1111-4111-8111-111111111111'

const oneOff = {
  id: 'task-1',
  title: 'Einreichcheck: Bauansuchen Haus A',
  dueAt: new Date('2026-09-18T23:59:59.999Z'),
  nextRunAt: null,
}

const scheduled = { ...oneOff, dueAt: null, nextRunAt: new Date('2026-09-21T08:00:00.000Z') }

const run = {
  id: 'run-1',
  status: 'running',
  conversationId: 's_conv_2',
}

const CREATE = { kind: 'submission_check', goal: 'Prüf die Einreichung' }

const post = (body: unknown = CREATE) =>
  POST(
    new NextRequest(`https://grid.test/api/projects/${PROJECT}/tasks/delegate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: PROJECT }) },
  )

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(isTaskAutomationEnabledForOrg).mockResolvedValue(true)
  vi.mocked(actingTurn).mockReturnValue(undefined)
  vi.mocked(delegateTask).mockResolvedValue({ definition: oneOff, run } as never)
})

describe('POST /api/projects/[id]/tasks/delegate', () => {
  it('creates the task in the project the path names, for the person the session names', async () => {
    await post()

    expect(delegateTask).toHaveBeenCalledTimes(1)
    const [session, input] = vi.mocked(delegateTask).mock.calls[0] as unknown as [
      { userId: string },
      Record<string, unknown>,
    ]
    expect(session.userId).toBe('user_1')
    expect(input).toMatchObject({ projectId: PROJECT, kind: 'submission_check', goal: 'Prüf die Einreichung' })
  })

  it('answers 201 with the task the delegation made', async () => {
    const response = await post()

    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({
      runId: 'run-1',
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

  it('hands the conversation of the agent’s turn, and none for a person', async () => {
    vi.mocked(actingTurn).mockReturnValue({ conversationId: 's_conv_1', answerMessageId: null, focus: null })
    await post()
    expect(vi.mocked(delegateTask).mock.calls[0][1]).toMatchObject({ conversationId: 's_conv_1' })

    vi.mocked(actingTurn).mockReturnValue(undefined)
    await post()
    expect(vi.mocked(delegateTask).mock.calls[1][1]).toMatchObject({ conversationId: null })
  })

  it('parses a bare due date to the end of that day in the office’s time zone and passes it on', async () => {
    await post({ ...CREATE, due: '2026-09-18' })
    expect(vi.mocked(delegateTask).mock.calls[0][1]).toMatchObject({
      dueAt: new Date('2026-09-18T22:59:59.999Z'),
    })
    expect(officeTimeZone).toHaveBeenCalledWith('org_1')
  })

  it('sends a cadence with its timezone and answers the schedule with no run', async () => {
    vi.mocked(delegateTask).mockResolvedValue({ definition: scheduled, run: null } as never)

    const response = await post({ ...CREATE, cadence: '0 8 * * 1', cadenceTimezone: 'Europe/Vienna' })

    expect(vi.mocked(delegateTask).mock.calls[0][1]).toMatchObject({
      cadence: { cron: '0 8 * * 1', timezone: 'Europe/Vienna' },
      dueAt: null,
    })
    expect(response.status).toBe(201)
    expect(await response.json()).toMatchObject({
      status: 'scheduled',
      conversationId: null,
      scheduled: true,
      nextRunAt: '2026-09-21T08:00:00.000Z',
    })
  })

  it('sends no cadence when none is given', async () => {
    await post()
    expect(vi.mocked(delegateTask).mock.calls[0][1]).toMatchObject({ cadence: null })
  })

  it('takes the legacy kind name and files it as its canonical kind', async () => {
    await post({ kind: 'einreichcheck', goal: 'Prüf das' })
    expect(vi.mocked(delegateTask).mock.calls[0][1]).toMatchObject({ kind: 'submission_check' })
  })

  it('refuses a body that is not a delegation, before anything is created', async () => {
    for (const body of [
      { ...CREATE, kind: 'deep-research' },
      { ...CREATE, goal: '   ' },
      { ...CREATE, cadence: '   ' },
      { ...CREATE, projectId: '99999999-9999-4999-8999-999999999999' },
    ]) {
      expect((await post(body)).status).toBe(400)
    }
    expect(delegateTask).not.toHaveBeenCalled()
  })

  it('refuses a workspace without task automation, and creates nothing', async () => {
    vi.mocked(isTaskAutomationEnabledForOrg).mockResolvedValue(false)

    const response = await post()

    expect(response.status).toBe(403)
    expect(isTaskAutomationEnabledForOrg).toHaveBeenCalledWith('org_1')
    expect(delegateTask).not.toHaveBeenCalled()
  })

  it('relays the service’s typed refusal with its sentence', async () => {
    vi.mocked(delegateTask).mockRejectedValueOnce(
      new ConversationConfinedError('task', 'Aus dieser Unterhaltung lässt sich keine Aufgabe anlegen.'),
    )
    const response = await post()
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({
      code: 'CONVERSATION_CONFINED',
      error: 'Aus dieser Unterhaltung lässt sich keine Aufgabe anlegen.',
    })
  })

  it('relays a forbidden cadence from the service', async () => {
    vi.mocked(delegateTask).mockRejectedValueOnce(new ForbiddenError('Für wiederkehrende Aufträge fehlt die Berechtigung project:skills:manage.'))
    expect((await post({ ...CREATE, cadence: '0 8 * * 1' })).status).toBe(403)
  })
})

describe('parseTaskDue', () => {
  it('reads a bare date as the END of that day at the office, in summer and in winter', () => {
    expect(parseTaskDue('2026-09-18', 'Europe/Vienna')?.toISOString()).toBe('2026-09-18T21:59:59.999Z')
    expect(parseTaskDue('2026-12-18', 'Europe/Vienna')?.toISOString()).toBe('2026-12-18T22:59:59.999Z')
  })

  it('takes the offset of that day around the clock change', () => {
    expect(parseTaskDue('2026-10-24', 'Europe/Vienna')?.toISOString()).toBe('2026-10-24T21:59:59.999Z')
    expect(parseTaskDue('2026-10-25', 'Europe/Vienna')?.toISOString()).toBe('2026-10-25T22:59:59.999Z')
  })

  it('keeps a full instant as it is, and reads nothing from what is no date', () => {
    expect(parseTaskDue('2026-09-18T09:00:00.000Z', 'Europe/Vienna')?.toISOString()).toBe('2026-09-18T09:00:00.000Z')
    expect(parseTaskDue('bis Freitag', 'Europe/Vienna')).toBeNull()
    expect(parseTaskDue(undefined, 'Europe/Vienna')).toBeNull()
  })
})
