/**
 * @vitest-environment node
 */
import type { ServerContext } from '@modelcontextprotocol/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reportingProgress } from './progress'

const notify = vi.fn(async (_sent: { params: { progress: number } }) => undefined)
const callWith = (_meta: object) => ({ mcpReq: { _meta, notify } }) as unknown as ServerContext
const after = (ms: number) => () => new Promise<string>((done) => setTimeout(() => done('answer'), ms))

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  notify.mockClear()
})

describe('progress of a call that takes long', () => {
  it('reports every few seconds, rising, and stops with the answer', async () => {
    const answered = reportingProgress(callWith({ progressToken: 'p' }), () => 'still running', after(12_000))
    await vi.advanceTimersByTimeAsync(12_000)
    expect(await answered).toBe('answer')
    expect(notify.mock.calls.map(([sent]) => sent)).toEqual([
      { method: 'notifications/progress', params: { progressToken: 'p', progress: 5, message: 'still running' } },
      { method: 'notifications/progress', params: { progressToken: 'p', progress: 10, message: 'still running' } },
    ])
    await vi.advanceTimersByTimeAsync(20_000)
    expect(notify).toHaveBeenCalledTimes(2)
  })

  it('says nothing for a quick call, so it stays one JSON answer, nor to a client that asked for no progress', async () => {
    const quick = reportingProgress(callWith({ progressToken: 'p' }), () => '', after(4_000))
    const unasked = reportingProgress(callWith({}), () => '', after(12_000))
    await vi.advanceTimersByTimeAsync(12_000)
    await Promise.all([quick, unasked])
    expect(notify).not.toHaveBeenCalled()
  })

  it('stops with a failure too, and hands it on', async () => {
    const failed = reportingProgress(callWith({ progressToken: 'p' }), () => '', () => Promise.reject(new Error('no')))
    await expect(failed).rejects.toThrow('no')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(notify).not.toHaveBeenCalled()
  })
})
