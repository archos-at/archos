/**
 * @vitest-environment node
 */
import { expect, it, vi } from 'vitest'
import { WORKER_BYTES } from '../../scripts/spec-workers.mjs'
import { COLLECT_ABOVE_BYTES, collectEarlierFiles } from './worker-memory'

it('frees what earlier files left before a worker outgrows the memory it was counted with', () => {
  const collect = vi.fn()
  collectEarlierFiles(COLLECT_ABOVE_BYTES, collect)
  expect(collect).not.toHaveBeenCalled()
  collectEarlierFiles(WORKER_BYTES, collect)
  expect(collect).toHaveBeenCalledTimes(1)
})
