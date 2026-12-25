#!/usr/bin/env node
import os from 'node:os'
import { fileURLToPath } from 'node:url'

export const FASTEST_WORKERS = 8
export const WORKER_BYTES = 1.5 * 2 ** 30

export function specWorkers({ cpus, freeBytes, allowed }) {
  const limit = /^[1-9]\d*$/.test(allowed ?? '') ? Number(allowed) : FASTEST_WORKERS
  return Math.max(1, Math.min(limit, FASTEST_WORKERS, cpus, Math.floor(freeBytes / WORKER_BYTES)))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(
    specWorkers({
      cpus: os.availableParallelism(),
      freeBytes: os.freemem(),
      allowed: process.env.PYTEST_XDIST_AUTO_NUM_WORKERS,
    }),
  )
}
