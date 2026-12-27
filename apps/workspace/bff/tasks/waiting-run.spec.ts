/**
 * @vitest-environment node
 */
import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('@/lib/runs/service', () => ({ applyRunLedgerOp: vi.fn() }))
vi.mock('./repository', () => ({ findRunById: vi.fn(), markRunWaiting: vi.fn(), updateRun: vi.fn() }))
vi.mock('./service', () => ({ recordRunOutcome: vi.fn() }))

import type { TaskRun } from '@/lib/db/schema/task-model'
import { applyRunLedgerOp } from '@/lib/runs/service'
import * as repository from './repository'
import { recordRunOutcome } from './service'
import { runChatId } from './task-thread'
import { endRunAnsweredIn, parkRun } from './waiting-run'

const RUN = '0e1b2c3d-1111-4111-8111-111111111111'
const run = { id: RUN, organizationId: 'org_1', status: 'waiting' } as unknown as TaskRun
const answer = { id: 'm-9', role: 'assistant', content: 'Fertig.', messageType: 'agent_response' }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(repository.findRunById).mockResolvedValue(run)
})

it('a run that asks waits, and one that already ended does not start waiting', async () => {
  vi.mocked(repository.markRunWaiting).mockResolvedValueOnce(true as never).mockResolvedValueOnce(false as never)
  expect(await parkRun(run)).toEqual({ waiting: true })
  expect(await parkRun(run)).toEqual({ waiting: false })
  expect(applyRunLedgerOp).toHaveBeenCalledOnce()
})

it('the answer in its chat ends the waiting run with that answer as its result', async () => {
  await endRunAnsweredIn('org_1', runChatId(RUN), answer)
  expect(repository.updateRun).toHaveBeenCalledWith(RUN, 'org_1', { resultMessageId: 'm-9' })
  expect(vi.mocked(recordRunOutcome).mock.calls[0]?.[1]).toEqual({ status: 'success', report: 'Fertig.' })
})

it.each([
  ['a person writes', 'org_1', { ...answer, role: 'user' }, run],
  ['the agent asks again', 'org_1', { ...answer, messageType: 'prompt' }, run],
  ['the answer was stopped', 'org_1', { ...answer, metadata: { stopped: true } }, run],
  ['the turn was refused', 'org_1', { ...answer, metadata: { refused: true } }, run],
  ['the turn failed', 'org_1', { ...answer, metadata: { routing_decision: 'error' } }, run],
  ['the run has already ended', 'org_1', answer, { ...run, status: 'succeeded' } as TaskRun],
  ['another office writes', 'org_2', answer, run],
])('the run goes on waiting or stays as it is when %s', async (_when, organizationId, message, stored) => {
  vi.mocked(repository.findRunById).mockResolvedValue(stored)
  await endRunAnsweredIn(organizationId, runChatId(RUN), message)
  expect(recordRunOutcome).not.toHaveBeenCalled()
})
