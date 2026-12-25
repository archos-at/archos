/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'
import {
  cancelRun,
  fetchLiveRunView,
  fetchRunView,
  RunViewError,
} from './run-view-client'

const view = {
  runId: 'run-1',
  taskId: null,
  backendJobId: 'job-1',
  conversationId: 's_conv',
  messageId: 'msg-1',
  status: 'running',
  ledger: null,
}

const respond = (status: number, body: unknown) =>
  vi.fn(
    async (_input: string, _init?: RequestInit) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      })
  )

describe('fetchRunView', () => {
  it('throws a typed error carrying the status on a refused request', async () => {
    await expect(
      fetchRunView('p1', 'run-1', respond(404, { error: 'Unknown run' }))
    ).rejects.toBeInstanceOf(RunViewError)
    await expect(fetchRunView('p1', 'run-1', respond(404, {}))).rejects.toMatchObject({
      status: 404,
    })
  })

  it('asks for the stream key only on the live read', async () => {
    const run = respond(200, view)

    const live = await fetchLiveRunView('p1', 'run-1', run)

    expect(run.mock.calls[0][0]).toBe('/api/projects/p1/runs/run-1?include=stream')
    expect(live.backendJobId).toBe('job-1')
  })

  it('rejects a body this build does not recognise rather than casting it', async () => {
    await expect(fetchRunView('p1', 'run-1', respond(200, { runId: 'run-1' }))).rejects.toThrow()
  })
})

describe('cancelRun', () => {
  it('throws a typed error carrying the status on a refusal', async () => {
    await expect(
      cancelRun('p1', 'run-1', respond(409, { error: 'This run has already ended' }))
    ).rejects.toMatchObject({ status: 409 })
    await expect(cancelRun('p1', 'run-1', respond(404, {}))).rejects.toBeInstanceOf(RunViewError)
  })
})
