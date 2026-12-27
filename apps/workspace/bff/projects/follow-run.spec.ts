import { describe, expect, it, vi } from 'vitest'
import { followRun, RUN_READ_FAILURES_TOLERATED, RUN_READ_INTERVAL_MS } from './follow-run'

interface Run {
  id: string
  status: 'working' | 'done'
}

const working: Run = { id: 'run_1', status: 'working' }
const done: Run = { id: 'run_1', status: 'done' }
const isWorking = (run: Run) => run.status === 'working'
const blip = new Error('blip')

describe('followRun', () => {
  it('reads the run at its pace until it stops working', async () => {
    const read = vi.fn<(runId: string) => Promise<Run>>().mockResolvedValueOnce(working).mockResolvedValueOnce(done)
    const wait = vi.fn(async () => undefined)
    expect(await followRun(working, { isWorking, read }, wait)).toBe(done)
    expect(read.mock.calls).toEqual([['run_1'], ['run_1']])
    expect(wait.mock.calls).toEqual([[RUN_READ_INTERVAL_MS], [RUN_READ_INTERVAL_MS]])
  })

  it('does not read a run that has already ended', async () => {
    const read = vi.fn<(runId: string) => Promise<Run>>()
    expect(await followRun(done, { isWorking, read })).toBe(done)
    expect(read).not.toHaveBeenCalled()
  })

  it('rides out failed reads and counts them anew after one that worked', async () => {
    const read = vi.fn<(runId: string) => Promise<Run>>()
    const failTolerated = () => Array.from({ length: RUN_READ_FAILURES_TOLERATED }, () => read.mockRejectedValueOnce(blip))
    failTolerated()
    read.mockResolvedValueOnce(working)
    failTolerated()
    read.mockResolvedValueOnce(done)
    expect(await followRun(working, { isWorking, read }, async () => undefined)).toBe(done)
  })

  it('gives up when one more read in a row fails', async () => {
    const read = vi.fn<(runId: string) => Promise<Run>>().mockRejectedValue(blip)
    await expect(followRun(working, { isWorking, read }, async () => undefined)).rejects.toBe(blip)
    expect(read).toHaveBeenCalledTimes(RUN_READ_FAILURES_TOLERATED + 1)
  })
})
