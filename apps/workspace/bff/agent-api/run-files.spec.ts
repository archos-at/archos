/**
 * @vitest-environment node
 */

import { describe, expect, it, vi } from 'vitest'
import { FileAllowance, MAX_ONE_FILE_BYTES, MAX_RUN_FILE_BYTES, runFile, sendRunFiles } from './run-files'

const MiB = 1024 * 1024

function fileOf(size: number, declared: number | null = size) {
  const cancel = vi.fn()
  let left = size
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (left === 0) return controller.close()
      const take = Math.min(left, MiB)
      left -= take
      controller.enqueue(new Uint8Array(take))
    },
    cancel,
  })
  return { file: runFile('plan', 'plan.pdf', 'application/pdf', declared, stream), cancel }
}

const send = async () => undefined
const read = (allowance: FileAllowance, size: number, declared?: number | null) => sendRunFiles(1, [fileOf(size, declared).file], allowance, send)

describe('what a run may read in files', () => {
  it('gives reads side by side the room there is, and keeps the rest for a later one', async () => {
    const allowance = new FileAllowance()
    const [first, second] = await Promise.all([read(allowance, 30 * MiB), read(allowance, 30 * MiB)])

    expect(first).toMatchObject({ files: [{ size: 30 * MiB }] })
    expect(second).toMatchObject({ error: expect.stringContaining('does not fit') })
    expect(allowance.left).toBe(MAX_RUN_FILE_BYTES - 30 * MiB)
    expect(await read(allowance, 1 * MiB)).toMatchObject({ files: [{ size: MiB }] })
  })

  it('refuses one file over the cap and names it, declared or not', async () => {
    for (const declared of [MAX_ONE_FILE_BYTES + 1, null]) {
      const answered = await read(new FileAllowance(), MAX_ONE_FILE_BYTES + 1, declared)
      expect(answered).toMatchObject({ error: expect.stringContaining('at most 30.0 MiB') })
    }
    expect(await read(new FileAllowance(), MAX_ONE_FILE_BYTES)).toMatchObject({ files: [{ size: MAX_ONE_FILE_BYTES }] })
  })

  it('takes a file the route already admitted only once', async () => {
    const allowance = new FileAllowance()
    allowance.take('plan.pdf', 20 * MiB)
    await sendRunFiles(1, [{ ...fileOf(20 * MiB).file, admitted: 20 * MiB }], allowance, send)
    expect(allowance.left).toBe(MAX_RUN_FILE_BYTES - 20 * MiB)
  })
})
