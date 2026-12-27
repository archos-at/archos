import { describe, expect, it } from 'vitest'
import { FASTEST_WORKERS, WORKER_BYTES, specWorkers } from './spec-workers.mjs'

const plenty = 64 * 2 ** 30

describe('specWorkers', () => {
  it('stops at the count past which more workers only cost CPU and memory', () => {
    expect(specWorkers({ cpus: 28, freeBytes: plenty })).toBe(FASTEST_WORKERS)
  })

  it('gives a small machine one worker a core', () => {
    expect(specWorkers({ cpus: 4, freeBytes: plenty })).toBe(4)
  })

  it('starts only the workers that fit in the free memory, and always one', () => {
    expect(specWorkers({ cpus: 28, freeBytes: 3 * WORKER_BYTES })).toBe(3)
    expect(specWorkers({ cpus: 28, freeBytes: 0 })).toBe(1)
  })

  it('takes a lower count from the caller, never a higher one', () => {
    expect(specWorkers({ cpus: 28, freeBytes: plenty, allowed: '2' })).toBe(2)
    expect(specWorkers({ cpus: 28, freeBytes: plenty, allowed: '14' })).toBe(FASTEST_WORKERS)
    expect(specWorkers({ cpus: 28, freeBytes: plenty, allowed: '' })).toBe(FASTEST_WORKERS)
  })
})
