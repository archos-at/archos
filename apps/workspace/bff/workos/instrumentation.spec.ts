/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { timedWorkOSCall } from './instrumentation'

describe('timedWorkOSCall', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubEnv('AUTHZ_SLOW_CALL_MS', undefined)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  async function runFor<T>(elapsedMs: number, result: () => T | Promise<T>): Promise<T> {
    const promise = timedWorkOSCall('authorization.check project:edit', async () => {
      await vi.advanceTimersByTimeAsync(elapsedMs)
      return result()
    })
    return promise
  }

  it('WARNs on a slow FAILURE too (a timeout that then throws still names the leg)', async () => {
    const boom = new Error('Request timeout after 30000ms')
    await expect(
      runFor(30_000, () => {
        throw boom
      }),
    ).rejects.toBe(boom)
    expect(console.warn).toHaveBeenCalledTimes(1)
    expect((console.warn as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]).toContain('30000ms')
  })
})
